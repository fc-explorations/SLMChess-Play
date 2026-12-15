# SLMChess Play

**What happens when you teach a small model to predict the next chess move from human games?** SLMChess lets you play the answer on your Mac. Pick a training level, set up a position, or let two models play each other. Everything runs locally after setup.

[Download for Apple silicon](https://github.com/fc-explorations/SLMChess-Play/releases/latest) · [Quick start](#quick-start) · [How the player chooses a move](#how-the-player-chooses-a-move)

## The idea

A chess game can be read as a sequence, with each move like the next token in a sentence. SLMChess learns from the moves people actually played. Given the board and recent moves, it predicts what a player from its training games might play next. The aim is to explore what a small model can learn from examples of human play, including the mistakes people make.

**SLM Easy**, **SLM Medium**, and **SLM Strong** learn from different groups of rated Lichess players. Each level has checkpoints for the opening, general play, and the endgame, so the app can use a model suited to the phase. The Elo ranges describe players in the training data. They aren’t measured ratings for the models.

## How the player chooses a move

1. **The model proposes.** It scores possible moves from the current board and recent move history. The chess rules determine which of those moves are legal.
2. **An optional tactical check looks at the reply.** With **Tactical lookahead** on, the app checks the opponent’s immediate replies to promising moves. It takes mate in one when available, avoids giving it away when possible, and discounts moves that lose material after accounting for a simple recapture.
3. **Move variety controls how predictable the choice is.** At 1 the app takes its top choice. Higher settings let it sample from more candidates.

Lookahead is on by default. It runs after the model scores the moves, so you can turn it off in **Settings** and compare the same checkpoint with and without the check. It’s a short tactical check, not a deep search: it can still miss a quiet threat or a combination several moves away. See [the tactical lookahead details](docs/tactical-lookahead.md).

## Quick start

1. On an **Apple silicon Mac**, download the Mac ZIP from [the latest release](https://github.com/fc-explorations/SLMChess-Play/releases/latest) and unzip it. You can also clone this repository or choose **Code → Download ZIP**. All three include the same nine trained models; no sign-in or separate weight download is required.
2. Install [uv](https://docs.astral.sh/uv/getting-started/installation/) if you don’t already have it (with Homebrew: `brew install uv`).
3. Open **Play SLMChess.command**, or run this from the app folder:

   ```sh
   /bin/zsh './Play SLMChess.command'
   ```

4. The launcher opens [the board in your browser](http://127.0.0.1:18765/). Choose **Play White**, **Play Black**, or **Model vs. model**, then click **New game**. Leave the launcher’s Terminal window open while you play. Press Control-C there to stop it.

The first launch needs internet to install Python and its dependencies. After that, play is local and does not need an API key, an engine service, or a connection. The bundled setup targets Apple silicon, not Intel Macs.

## Try it

- **Same position, two settings.** Open **Set up position**, place pieces or paste a FEN, and start from there. Try the same position with tactical lookahead on and off. Set **Move variety** to 1 if you want to isolate the effect of the tactical check.
- **Model vs. model.** Pick the levels for both sides and use **Auto-play** to watch them. Use **Replay** to step through the game or **Copy PGN** to take it to another chess app.

## Optional: play against Stockfish

The nine SLM models work out of the box. To add the local Stockfish opponent, install it once with Homebrew and reload the board:

```sh
brew install stockfish
```

Choose **Stockfish Easy**, **Stockfish Medium**, or **Stockfish Strong** in either player menu. Easy uses Stockfish’s lowest built-in skill (0); Medium uses 5 and Strong uses 20. These are skill settings, not Elo ratings. All three use a fixed 12,000-node budget per move. SLM’s **Tactical lookahead** and **Move variety** do not change Stockfish’s play.

Stockfish runs locally and is not bundled in the ZIP. If you use a separate installation, set `SLMCHESS_STOCKFISH` to the path of the executable before launching. For comparisons, keep the Stockfish version and preset fixed, and swap colors over the same positions.

### Evaluation bar

With Stockfish installed, turn on **Settings → Evaluation bar** to see its position score beside the board. The bar matches the board palette and works during play and replay. Positive values favor your side, or White in **Model vs. model**; `M3` means mate in three and `−M3` means the opponent has mate in three. Analysis is separate from both players and doesn’t change their moves. The bar is off by default.

## What’s included

The download contains the player and nine trained checkpoints in [`checkpoints/`](checkpoints/), alongside the launcher. That folder also holds the routing settings and [SHA-256 checksums](checkpoints/MANIFEST.json). The models learned from [Lichess rated game exports](https://database.lichess.org/); the game archives, training scripts, and notebooks aren’t part of the public player. [Artwork credits and licenses](web/pieces/ATTRIBUTION.md) are included.

If you’re upgrading, stop the previous player first. If port 18765 is busy, run `SLMCHESS_PORT=18766 /bin/zsh './Play SLMChess.command'` and use the URL printed in Terminal.
