from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import chess

from smlchess.app import create_app
from smlchess import stockfish_local


class StockfishLocalTest(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.api = create_app(directory.name).test_client()

    def test_missing_stockfish_is_optional(self):
        with patch.object(stockfish_local, "executable", return_value=None):
            models = self.api.get("/api/models").get_json()["models"]
            self.assertIn({"tier": "stockfish-easy", "label": "Stockfish Easy", "available": False}, models)
            reply = self.api.post("/api/play", json={"tier": "stockfish-easy"})
            self.assertEqual(reply.status_code, 503)

    def test_stockfish_has_three_fixed_presets(self):
        with patch.object(stockfish_local, "executable", return_value="/installed/stockfish"):
            rows = self.api.get("/api/models").get_json()["models"]
            self.assertEqual([r["label"] for r in rows if r["tier"].startswith("stockfish-")],
                             ["Stockfish Easy", "Stockfish Medium", "Stockfish Strong"])
        self.assertEqual(self.api.post("/api/play", json={"tier": "stockfish-unknown"}).status_code, 400)

    def test_stockfish_does_not_need_an_slm_checkpoint(self):
        with (patch.object(stockfish_local, "executable", return_value="/installed/stockfish"),
              patch.object(stockfish_local, "choose", return_value=(chess.Move.from_uci("e7e5"), "Stockfish test")) as choose):
            result = self.api.post("/api/play", json={"tier": "stockfish-easy", "moves": ["e2e4"]})
            self.assertEqual(result.status_code, 200)
            self.assertEqual(result.get_json()["moves"], ["e2e4", "e7e5"])
            self.assertEqual(choose.call_args.args[2], 0)
            self.assertEqual(result.get_json()["engine"], "Stockfish test")

    def test_evaluation_keeps_white_point_of_view_and_keeps_board(self):
        with (patch.object(stockfish_local, "executable", return_value="/installed/stockfish"),
              patch.object(stockfish_local, "evaluate", return_value={"cp": -115, "mate": None}) as evaluate):
            result = self.api.post("/api/evaluation", json={"moves": ["e2e4"]})
            self.assertEqual(result.get_json(), {"cp": -115, "mate": None})
            self.assertEqual([m.uci() for m in evaluate.call_args.args[1].move_stack], ["e2e4"])

    def test_finished_game_does_not_start_stockfish(self):
        with patch.object(stockfish_local, "evaluate") as evaluate:
            reply = self.api.post("/api/evaluation", json={"moves": ["f2f3", "e7e5", "g2g4", "d8h4"]})
            self.assertEqual(reply.get_json(), {"cp": None, "mate": None, "result": "0-1"})
            evaluate.assert_not_called()

    def test_evaluation_reports_missing_engine(self):
        with patch.object(stockfish_local, "executable", return_value=None):
            self.assertEqual(self.api.post("/api/evaluation", json={}).status_code, 503)
