<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="macos/HeaderMark-dark.svg">
    <img src="macos/HeaderMark.svg" alt="SLMChess circuit knight logo" width="112" height="112">
  </picture>
</p>

# SLMChess Play

**[Download SLMChess.app for Apple silicon (.dmg)](https://github.com/fc-explorations/SLMChess-Play/releases/latest/download/SLMChess.dmg)**

**What happens when you teach a small model to predict the next chess move from human games?** SLMChess lets you play the answer on your Mac. Pick a training level, set up a position, or let two models play each other. Everything runs locally after setup.

Inspired by David Louapre’s [*Learning to pretrain with chess, part 1*](https://huggingface.co/spaces/dlouapre/pretraining-1-first-model), which treats chess moves as a language-modeling task.

[Download for Apple silicon](https://github.com/fc-explorations/SLMChess-Play/releases/latest) · [Quick start](#quick-start) · [How the player chooses a move](#how-the-player-chooses-a-move)

## The idea

A chess game can be read as a sequence, with each move like the next token in a sentence. SLMChess learns from the moves people actually played. Given the board and recent moves, it predicts what a player from its training games might play next. The aim is to explore what a small model can learn from examples of human play, including the mistakes people make.

**SLM Easy**, **SLM Medium**, and **SLM Strong** learn from different groups of rated Lichess players. Each level has checkpoints for the opening, general play, and the endgame, so the app can use a model suited to the phase. The Elo ranges describe players in the training data. They aren’t measured ratings for the models.

The nine December 2026 checkpoints use 12 board-encoder blocks and were trained on 25.86 million positions. Every checkpoint improved held-out next-move accuracy compared with the previous lineup on the same evaluation positions. That measures move prediction, not playing Elo; it is not evidence of a measured rating increase.

## How the player chooses a move

1. **The model proposes.** It scores possible moves from the current board and recent move history. The chess rules determine which of those moves are legal.
2. **An optional tactical check looks at the reply.** With **Tactical lookahead** on, the app checks the opponent’s immediate replies to promising moves. It takes mate in one when available, avoids giving it away when possible, and discounts moves that lose material after accounting for a simple recapture.
3. **Move variety controls how predictable the choice is.** At 1 the app takes its top choice. Higher settings let it sample from more candidates.

Lookahead is on by default. It runs after the model scores the moves, so you can turn it off in **Settings** and compare the same checkpoint with and without the check. It’s a short tactical check, not a deep search: it can still miss a quiet threat or a combination several moves away. See [the tactical lookahead details](docs/tactical-lookahead.md).

## Quick start

1. On an **Apple silicon Mac** (macOS 14 or later), download **SLMChess.dmg** from [the latest release](https://github.com/fc-explorations/SLMChess-Play/releases/latest).
2. Open the disk image and drag **SLMChess.app** to **Applications**. Then open **SLMChess** from Applications.
3. Choose **Play White**, **Play Black**, or **Model vs. model**, then click **New game**.

SLMChess.app includes Python, the chess library, Stockfish 19, and all nine trained models. No Terminal, Homebrew, or first-launch download is needed. Play and analysis work offline.

This community build is not Apple-notarized. If macOS blocks the first launch and you trust the GitHub download, first verify the published checksum, then follow [Apple’s Open Anyway instructions](https://support.apple.com/en-gb/102445). There is no need to change your system-wide security settings. The app was tested on Apple silicon; it does not support Intel Macs.

### Run from source instead

Clone this repository or choose **Code → Download ZIP**. All nine checkpoints are included. Install [uv](https://docs.astral.sh/uv/getting-started/installation/) once (for example, `brew install uv`), then launch **Play SLMChess.command**, or run:

```sh
/bin/zsh './Play SLMChess.command'
```

The launcher opens the board at `http://127.0.0.1:18765/`. This source setup needs internet for the first run to install dependencies. The [Mac app build script](macos/build-app.sh) can build the Finder app on Apple silicon with Apple Command Line Tools, `uv`, and `rsvg-convert`.

## Try it

- **Same position, two settings.** Open **Set up position**, place pieces or paste a FEN, and start from there. Try the same position with tactical lookahead on and off. Set **Move variety** to 1 if you want to isolate the effect of the tactical check.
- **Model vs. model.** Pick the levels for both sides and use **Auto-play** to watch them. Use **Replay** to step through the game or **Copy PGN** to take it to another chess app.

## Stockfish

The Mac app includes Stockfish 19. Choose **Stockfish Easy**, **Stockfish Medium**, or **Stockfish Strong** in either player menu. The presets use skill levels 0, 5, and 20 at a fixed 12,000-node budget; these are not Elo ratings. SLM’s **Tactical lookahead** and **Move variety** do not change Stockfish’s play.

When running from source rather than using the Mac app, an installed Stockfish can be detected from PATH or specified with `SLMCHESS_STOCKFISH`.

### Evaluation bar

Turn on **Settings → Evaluation bar** to see its position score beside the board. The fill starts at your end of the board (White’s in **Model vs. model**) and uses the light square color for White or the dark square color for Black. The bar works during play and replay. The number always uses White’s perspective: positive favors White and negative favors Black. `M3` means White can mate in three; `−M3` means Black can mate in three. Analysis is separate from both players and doesn’t change their moves. The bar is off by default.

## License

The public player software is [GPLv3](COPYING). [Third-party notices and corresponding source](THIRD_PARTY.md) cover Stockfish, the chess library, and the other bundled components.

## What’s included

The download contains the player and nine trained checkpoints in [`checkpoints/`](checkpoints/), alongside the launcher. That folder also holds the routing settings and [SHA-256 checksums](checkpoints/MANIFEST.json). The models learned from [Lichess rated game exports](https://database.lichess.org/); the game archives, training scripts, and notebooks aren’t part of the public player. [Artwork credits and licenses](web/pieces/ATTRIBUTION.md) are included.

If you’re upgrading, stop the previous player first. If port 18765 is busy, run `SLMCHESS_PORT=18766 /bin/zsh './Play SLMChess.command'` and use the URL printed in Terminal.
