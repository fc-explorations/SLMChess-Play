import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import chess

from smlchess.app import create_app
from smlchess.lookahead import material, reply_balance, weighted_choice


def move(uci):
    return chess.Move.from_uci(uci)


class LookaheadTest(unittest.TestCase):
    def test_mate_outside_shortlist_beats_policy(self):
        board = chess.Board()
        for uci in ("f2f3", "e7e5", "g2g4"):
            board.push_uci(uci)
        mate = move("d8h4")
        ranked = [(m, 10 if m != mate else 0) for m in board.legal_moves]
        ranked.sort(key=lambda pair: pair[1], reverse=True)
        self.assertEqual(weighted_choice(board, ranked, set(m for m, _ in ranked), 1), mate)

    def test_escape_mate_even_outside_preferred_moves(self):
        board = chess.Board()
        board.push_uci("f2f3")
        board.push_uci("e7e5")
        dangerous, safe = move("g2g4"), move("g2g3")
        self.assertIsNone(reply_balance(board, dangerous, chess.WHITE))
        ranked = [(dangerous, 20.0), (safe, 0.0)]
        self.assertEqual(weighted_choice(board, ranked, {dangerous}, 1), safe)

    def test_expands_all_five_when_every_proposal_allows_mate(self):
        board = chess.Board("4r1k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1")
        preferred = [move(uci) for uci in ("d1d4","d1d5","d1d6","d1d7","d1a4")]
        safe = move("h2h3")
        ranked = [(m, float(5-i)) for i,m in enumerate(preferred)] + [(safe, 0.)]
        self.assertTrue(all(reply_balance(board, m, chess.WHITE) is None for m in preferred))
        self.assertIsNotNone(reply_balance(board, safe, chess.WHITE))
        self.assertEqual(weighted_choice(board, ranked, set(preferred), 1), safe)

    def test_hanging_knight_divides_weight_by_eight(self):
        board = chess.Board("4k3/8/8/3p4/8/2N5/8/4K3 w - - 0 1")
        hanging, safe = move("c3e4"), move("c3a4")
        fen = board.fen()
        ranked = [(hanging, 0.0), (safe, 0.0)]
        self.assertEqual(material(board, chess.WHITE)-reply_balance(board, hanging, chess.WHITE), 3)
        with patch("smlchess.lookahead.choices", return_value=[safe]) as sample:
            self.assertEqual(weighted_choice(board, ranked, {hanging,safe}, 2), safe)
            self.assertEqual(sample.call_args.args[0], [safe, hanging])
            self.assertAlmostEqual(sample.call_args.kwargs["weights"][1], .125)
        self.assertEqual(board.fen(), fen)
        self.assertFalse(board.move_stack)

    def test_recapture_does_not_penalize_an_even_trade(self):
        board = chess.Board("4k3/8/3p4/8/3PP3/8/8/4K3 w - - 0 1")
        self.assertEqual(reply_balance(board, move("e4e5"), chess.WHITE), material(board, chess.WHITE))

    def test_app_defaults_on_and_can_opt_out(self):
        with tempfile.TemporaryDirectory() as d:
            Path(d, "weak.pt").touch()
            client = create_app(d).test_client()
            with patch("smlchess.app.load_checkpoint", return_value=object()), patch("smlchess.app.choose_move", return_value=move("e2e4")) as choose:
                self.assertEqual(client.post("/api/play",json={"tier":"weak"}).status_code,200)
                self.assertIs(choose.call_args.kwargs["lookahead"], True)
                self.assertEqual(client.post("/api/play",json={"tier":"weak","lookahead":False}).status_code,200)
                self.assertIs(choose.call_args.kwargs["lookahead"], False)
            self.assertEqual(client.post("/api/play",json={"tier":"weak","lookahead":"false"}).status_code,400)
