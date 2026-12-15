# SLMChess Play

Play chess against three trained small language models on your Mac.

## Download and play on Mac

Use an **Apple silicon Mac** and a current browser. The first launch needs internet to install Python and the playback dependencies; after that, the game and all inference run locally. No chess dataset, training, engine service, or API key is needed. Intel Macs are not supported by this prebuilt setup.

1. Download the [latest Mac ZIP](https://github.com/fc-explorations/SLMChess-Play/releases/latest) under Assets. No GitHub sign-in is required. Or clone this repository or choose **Code → Download ZIP**: both include the nine trained checkpoints on the default branch.
2. Unzip it into a regular local folder. Install [uv](https://docs.astral.sh/uv/getting-started/installation/) once if needed (with Homebrew: `brew install uv`).
3. Open **Play SLMChess.command** from the unzipped folder, or run the following from that folder in Terminal:

   ```sh
   /bin/zsh './Play SLMChess.command'
   ```

4. The launcher opens [the local chessboard](http://127.0.0.1:18765/). Pick **Play White**, **Play Black**, or **Model vs. model**, then select **New game**. Leave the launcher’s Terminal window open while playing. Press Control-C in that window to stop the local server.

The repository and Mac ZIP both contain the app and nine checkpoints: opening, general, and endgame for **Weak**, **Medium**, and **Strong**. Keep `checkpoints/` beside the launcher; it also contains routing settings and a SHA-256 manifest. The Elo ranges describe training players, not independently measured engine ratings. The weights were trained from [Lichess rated game exports](https://database.lichess.org/); those exports are CC0 and are not bundled.

**Tactical lookahead** is on by default. It checks immediate replies before the model plays, avoids checkmate in one when possible, and reduces the odds of moves that drop material. Turn it off in **Settings** to play with the original model policy. See [how tactical lookahead works](docs/tactical-lookahead.md).

If you are upgrading, stop the previous player before starting the new one. If port 18765 is already occupied, start with `SLMCHESS_PORT=18766 /bin/zsh './Play SLMChess.command'` and use the URL printed in Terminal. Use Chrome for the styled model dropdowns.


Artwork credits and licenses are in [web/pieces/ATTRIBUTION.md](web/pieces/ATTRIBUTION.md).
