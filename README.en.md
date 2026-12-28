# What does your Claude Code usage cost?

[Русская версия](README.md)

A script that reads the Claude Code logs on your computer and prices them at Anthropic API rates: where the tokens went, which chats cost the most, and how the price of a request grows in a long chat.

One file, no dependencies. It makes no network requests and changes no files.

## Run

You need Node.js 18 or newer.

```bash
curl -fsSLO https://raw.githubusercontent.com/FistLDev/claude-code-cost/main/claude-cost.js
node claude-cost.js --lang en
```

Windows, PowerShell:

```powershell
irm https://raw.githubusercontent.com/FistLDev/claude-code-cost/main/claude-cost.js -OutFile claude-cost.js
node claude-cost.js --lang en
```

Without `--lang en` the output is in Russian and in roubles.

## Example

```text
Claude Code: 12 Oct 2026 – 29 Dec 2026
Active days: 54, chats: 85, model requests: 15,951

At Anthropic API prices: $1,744
This is an estimate from token counts, not a bill. On a subscription you pay its price.

Where it went
  Reading context from cache                 $825   47%
  Writing context to cache                   $649   37%
  New uncached input                       $0.128   0%
  Model output                               $270   15%

Average request by context size
  under 100k tokens                        $0.056   2,696 req.
  100k–300k tokens                         $0.093   8,227 req.
  300k tokens and up                       $0.164   5,028 req.

Median chat: $1.74. The top 9 of 85 took 83% of the total.
```

The output is shortened here: the script also lists models and the most expensive chats.

## Options

| Option | What it does |
|---|---|
| `--days 30` | only the last 30 days |
| `--hide` | hides folder names, handy for a screenshot |
| `--json` | totals as JSON |
| `--lang en` | English output in dollars |
| `--rate 90` | roubles per dollar, for the Russian output and JSON |

If your logs are not in `~/.claude`, set the folder in `CLAUDE_CONFIG_DIR`.

## How it counts

- It takes token counts from every model answer. One answer is logged several times, and the duplicates are dropped.
- New input, 5-minute and 1-hour cache writes, cache reads and output each have their own price, from the [Anthropic price list](https://platform.claude.com/docs/en/about-claude/pricing) as of 28 December 2026.
- Models without a known price are listed separately and left out of the total.
- It cannot see logs that have been deleted.

Tested on macOS. If something is wrong on Windows or Linux, please open an issue.

## Who made it

Alexey Simonenkov, author of [Smena](https://smena-api.ru/), a rouble-paid API gateway to Claude, GPT, Gemini and DeepSeek (site in Russian). The Russian output and the JSON also show the same tokens at Smena prices. This project is not affiliated with Anthropic.

## License

MIT
