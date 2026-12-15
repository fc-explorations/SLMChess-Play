# Tactical lookahead

Tactical lookahead is an inference-time check, on by default in the app.
It makes one model forward pass, just like ordinary play. It does not update
weights or change training, phase routing, or checkpoints. Turn it off
in **Settings → Tactical lookahead** for the original policy and variety
behavior. The setting is saved in the browser. The API accepts the boolean
`lookahead` on `POST /api/play`, defaulting to `true`. Direct Python callers
of `choose_move` remain policy-only unless they pass `lookahead=True`.

1. In policy order, check every legal move for immediate mate and take one if
   available, even if it was not in the shortlist.
2. Take up to five policy moves after the existing repetition preference.
   For each move, try every legal opponent reply on a scratch board. Score
   material from the original player's perspective: pawn 1, knight 3,
   bishop 3, rook 5, queen 9; kings do not count. After an opponent capture,
   also check legal replies that recapture on its destination square. Keep
   the better material score with or without that optional recapture. This
   is a material snapshot, not a license to skip a turn.
3. Let `loss` be the positive drop from the current material balance to the
   worst reply's adjusted balance. Each lost pawn point halves the model's
   weight: `new_logit = old_logit - log(2) * loss`. This does not boost a move
   just because it wins material. Stalemate evaluates to neutral material.
4. Remove moves that allow immediate mate. If all five do, check the remaining
   legal moves for a safe alternative before accepting an unavoidable loss.
   When all moves allow mate, fall back to the model's best repetition-aware
   option. With **Move variety** set to 1, choose the highest adjusted logit.
   Higher settings sample by the adjusted weights among up to that many
   surviving candidates.

This is a two-ply scan (our move and their reply) plus one restricted recapture
ply. It is not a full search or a position-value model. It can miss quiet
positional losses, tactics farther out, and material it could win with a move
outside the shortlist. It has not yet been shown to improve playing strength.
A fair A/B test uses the same frozen checkpoints, fixed starts, color swaps
and equal sampling settings, reports tactical errors and latency, and keeps
mate/capture/recapture fixtures separate from match results.
