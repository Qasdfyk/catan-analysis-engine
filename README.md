# catan-analysis-engine

Play Catan against three bots in your browser, then see the whole game reviewed, in the spirit of a chess game review: your chance to win after every move, how much of it was the dice, a grade for every decision, the better move when there was one, and why it was better.

**[Play it here](https://qasdfyk.github.io/catan-analysis-engine/)**. No account and no server: the rules, the bots and the review all run on your computer.

## How it works

1. **The game.** The rules are the Rust crate of [catan-project](https://github.com/Qasdfyk/catan-project), the multiplayer game this repo grew out of, compiled to WebAssembly. The board and the game screen are its React components. The bots are this repo's C++ engine: "normal" is a rule-based bot with table manners, "hard" plays the game out before every move ([docs/web.md](docs/web.md#the-play-page), [docs/mcts.md](docs/mcts.md)).
2. **The engine.** The same rules once more in C++20, the board as bitmasks, about 10 000 random games a second on one core ([docs/rules-engine.md](docs/rules-engine.md), [docs/performance.md](docs/performance.md)). A difference test holds it to catan-project's Python rules after every move ([docs/difftest.md](docs/difftest.md)).
3. **The chance to win.** From any position the engine draws the hidden cards and plays the game out hundreds of times with bots in every seat ([docs/win-chances.md](docs/win-chances.md)). The bots are a zoo of styles, the strongest of each found by MAP-Elites over 7.4 million games ([docs/zoo.md](docs/zoo.md), [docs/map-elites.md](docs/map-elites.md)).
4. **The review.** Every decision is compared with the moves the player could have made instead, judged only on what that player could see. The opening settlements, trades, answers to offers and discards are included ([docs/move-review.md](docs/move-review.md), [docs/setup-review.md](docs/setup-review.md)). One score per player sums it up ([docs/accuracy.md](docs/accuracy.md)).

Each part has its own write-up in [docs/](docs/README.md), with the numbers and what they do not show. The steps it was built in are in [docs/plan.md](docs/plan.md).

The review looks at finished games only. Nothing here gives advice during a game.

## Build

Needs CMake 3.25+, a C++20 compiler (GCC or Clang) and network access on the first configure, which downloads nlohmann/json, GoogleTest, Google Benchmark and (for the `python` preset) pybind11 at pinned versions.

```sh
cmake --preset release          # configure into build/release
cmake --build --preset release -j"$(nproc)"
ctest --preset release
```

Presets:

| Preset | What |
|---|---|
| `debug` | Debug build with AddressSanitizer and UBSan |
| `release` | Release build with the default compiler |
| `clang-release` | Release build with `clang++` |
| `profile` | Release build with debug info and frame pointers, for `perf` |
| `python` | The `cae_py` module for the difference test, built for catan-project's backend Python |
| `wasm` | The WebAssembly module for the web viewer (needs Emscripten, see [docs/web.md](docs/web.md)) |

`scripts/check.sh` runs the first three (configure, build, test), runs the benchmarks briefly to prove they work, plays zoo games, a short arena match, a tiny MAP-Elites search, the validation set and the sanity positions (and the Catanatron bridge where Catanatron is installed), builds the `python` preset and runs the difference test against catan-project, which must be checked out next to this repo, then builds the `wasm` preset, the rules for the play page and the site, and plays a whole game on both levels in a headless browser. GitHub Actions is off for this repo, so this script is the check before merging. `scripts/check.sh --bench` also runs the benchmarks for real.

Replay a game record downloaded from the platform:

```sh
build/release/tools/catan_replay catan-AB12CD.json
```

Play random games and see how fast they go:

```sh
build/release/tools/catan_selfplay --games 20000 --threads 8
```

Match two bots, stopping as soon as the result is clear:

```sh
build/release/tools/catan_arena --candidate zoo:ore-wheat/fair --opponents hard --sprt 0.25 0.30 --threads 8
```

Open the site (after the `wasm` build; `build-table.sh` builds the rules for the play page and needs Rust):

```sh
scripts/build-table.sh
cd web && npm ci && npm run dev
```

Run one benchmark:

```sh
build/release/benchmarks/catan_benchmarks --benchmark_filter=BM_TouchingPopcount
```

See [docs/benchmarks.md](docs/benchmarks.md) for getting numbers you can trust, and [docs/performance.md](docs/performance.md) for the results and the profile.

## Layout

- `include/catan/`: public headers of the `catan` library (namespace `cae`).
- `src/`: library sources.
- `tests/`: unit tests (GoogleTest).
- `benchmarks/`: microbenchmarks (Google Benchmark).
- `tools/`: `catan_replay` (replay a record), `catan_selfplay` (whole games between random or zoo bots, games per second), `catan_zoo_check` (the C++ zoo against the Go bots on records), `catan_winrate` (chances to win by Monte Carlo, luck and decisions, calibration), `catan_arena` (matches, SPRT, Catanatron through `catanatron_bridge.py`), `catan_validate` (set A, the baseline model, sanity positions), `catan_map_elites` (MAP-Elites over the zoo), `catan_setup` (review of the initial placement), `catan_mcts` (what the searching bot thinks of the decisions of a recorded game), `catan_review` (the move review of recorded games), `difftest.py` (the difference test) and `bench_python.py` (games per second of the Python engines).
- `python/`: the pybind11 module the difference test loads.
- `wasm/`: the Embind bindings of the WebAssembly module.
- `web/`: the site (TypeScript, React, Vite): the start page, the play page and the review, all static, drawing catan-project's own board and game screen.
- `data/`: the frozen validation set A and the baseline model (docs/arena.md), the MAP-Elites archive `elites.json` and the hand-made zoo on its final deals `zoo-styles.json` (docs/map-elites.md).
- `cmake/`: dependency pins.
- `scripts/check.sh`: the local CI. `scripts/deploy-pages.sh`: publishes the site to GitHub Pages.
- `docs/`: notes.

## License

MIT. Catan is a trademark of its owner; this project is not affiliated with it.
