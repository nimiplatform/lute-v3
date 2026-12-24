> **Independent Nimi adaptation** of [LuteOrg/lute-v3](https://github.com/LuteOrg/lute-v3)
>
> Nimi maintains this unofficial fork. No upstream endorsement is implied. [Report issues with this version to Nimi](https://github.com/nimiplatform/nimi/issues).
>
> Upstream maintainers are welcome to take over the integration. We honor requests to remove it even when the license allows continued use. [Adaptation policy](https://github.com/nimiplatform/nimi/blob/main/OPEN_SOURCE_ADAPTATIONS.md) · [ecosystem@nimi.ai](mailto:ecosystem@nimi.ai)

# Lute v3

[![tests](https://github.com/jzohrab/lute_v3/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/jzohrab/lute_v3/actions/workflows/ci.yml?query=branch%3Amaster)
[![code style: black](https://img.shields.io/badge/code%20style-black-000000.svg)](https://github.com/psf/black)
[![linting: pylint](https://img.shields.io/badge/linting-pylint-yellowgreen)](https://github.com/pylint-dev/pylint)
[![coverage](https://img.shields.io/endpoint?url=https://gist.githubusercontent.com/jzohrab/a15001ec2ff889f7be0b553df9881566/raw/covbadge.json)](https://github.com/jzohrab/lute_v3/actions/workflows/ci.yml?query=branch%3Amaster)
[![Discord Server](https://badgen.net/badge/icon/discord?icon=discord&label)](https://discord.gg/CzFUQP5m8u)


This repo contains the Nimi native Electron adaptation of **LUTE (Learning Using Texts) v3**, running the real upstream Python/Flask + SQLAlchemy + SQLite + Waitress graded reading and vocabulary engine.

- **Upstream repository:** [LuteOrg/lute-v3](https://github.com/LuteOrg/lute-v3) (MIT License)
- **Upstream baseline commit:** `933d0840aede93b3999e6017ba7f5eba5e41206d`
- **Nimi adaptation (`nimi` branch):** Native Electron host (`carriers: [native]`, `src-electron/`) managing an isolated CPython 3.12 `.venv` running upstream `lute` + Waitress WSGI + SQLite (`userData/lute-data/lute.db`), paired with a non-intrusive on-demand Nimi **AI Reading Tutor** overlay (`tutor` text generation + optional `tts` audio synthesis) and live SQLite `integration.provide` (`io.github.nimiplatform.lute-v3.vocabulary.v1`) for partner apps such as Qwerty Learner.

To learn more about Lute v3, or to install the original Python server directly, please see the [Lute v3 manual](https://luteorg.github.io/lute-manual/).

![Lute v3 demo](https://luteorg.github.io/lute-manual/assets/intro.gif)

# Getting Started

## Users

See the [Lute v3 manual](https://luteorg.github.io/lute-manual/).  Hop onto the [Discord](https://discord.gg/CzFUQP5m8u) too.

## Developing

For more information on building and developing, please see [Development](../../wiki/Development).

## Contributing

If you'd like to contribute code to Lute (hooray!), check out the [Contribution Guidelines](../../wiki/Contributing).  And with every repo star, an angel gets its wings.

# License

Lute uses the MIT license: [LICENSE](./LICENSE.txt)
