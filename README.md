# Orchestra

A local web page that runs your own Claude Code as a small team of agents. You write in a group chat, they split the work between them, and you can watch them do it in a pixel art office.

There is no API key to set up. It starts the `claude` command that is already on your computer and uses the login you have there.

I built it because I wanted several Claude Code agents that talk to each other and check each other's work, without having to look at a pile of terminals.

## How it works

You pick a project folder and write what you want. Orchestra starts `claude` in that folder, and the main session becomes the orchestrator. It makes the plan and gives the work to the other agents, but it doesn't edit files itself. Claude Code hooks tell the server what every agent is doing, and that is what you see in the chat and the office.

They work on your real files, the same as Claude Code in a terminal. Nothing is committed until you ask for it.

There are three ways to work:

- Together: you write, they answer, you approve things.
- Research: from 15 minutes to 6 hours, they only look things up and present what they found. Nothing in the project changes.
- Build alone: same hours, but they plan, build and test without asking you, and present the result at the end.

When they work without you they stop at 90% of your 5-hour usage limit.

## The team

| Agent | Model | Can edit | Job |
|---|---|---|---|
| orchestrator | Opus | only its notes | plans and hands out the work |
| explorer | Haiku | nothing | reads the project |
| researcher | Sonnet | nothing | looks things up on the web |
| checker | Sonnet | nothing | opens the sources again to see if the claims are true |
| architect | Opus | nothing | splits the work into parts |
| coder | Sonnet | code | writes the code |
| tester | Sonnet | tests | writes and runs tests |
| reviewer | Opus | nothing | looks for bugs in the change |
| security | Opus | nothing | looks for security problems |
| docs | Haiku | docs | updates the docs |

You can change the model of each one, or leave it a note like "prefer plain CSS".

## What else it does

- Checks research reports against the pages the agents really opened. Links nobody opened and quotes nobody read go back to be fixed.
- Keeps a memory for every project, so a new chat knows where you stopped.
- Has a to-do list per project that the team can work through.
- Shows what changed, and can put the files back to how they were before any of your messages.
- Previews the page you are building next to the chat.
- Can make 2 or 3 different designs of a page so you can compare them and pick one.
- Searches all chats and reports with Cmd+K or Ctrl+K.
- Sends browser notifications when the team needs you.
- Can put a project on GitHub, after checking it for keys and personal paths.

## Run it

You need Node.js 20 or newer, and [Claude Code](https://docs.claude.com/en/docs/claude-code) installed and logged in. It works on macOS and should work on Linux, but I have only used it on a Mac.

```bash
npm install
npm start
```

Then open the link it prints. The key in the link is there so that only your browser can use the page.

There is a small `playground` project with bugs on purpose, so you can try things without touching your own code.

| Variable | Default | What it is |
|---|---|---|
| `ORCHESTRA_PORT` | `4517` | port of the server |
| `ORCHESTRA_HOME` | `~/.orchestra` | where chats, settings, skills and the playground are kept |
| `ORCHESTRA_CLAUDE_BIN` | `claude` | path to the Claude Code command |

For development, `npm run dev` runs the server and Vite with hot reload, and `npm test` runs the tests.

`server/` is Node and TypeScript, with node-pty for the Claude Code sessions and ws for live updates. `web/` is React, Vite and Tailwind. The office is drawn on a canvas.

## Safety

The agents run commands on your computer, so every tool call goes through a check first (`server/src/policy.ts`). It blocks things like `rm -rf`, `sudo`, `git push`, and reading `.env` files or SSH keys. Commands run in Claude Code's sandbox and ask you first. You can let the ones that stay in the sandbox run without asking, but deleting files, changing git or looking outside the project still asks while you are there.

The server listens only on `127.0.0.1`.

These checks catch the obvious cases. A script the team runs can do more than its command shows, so still read what you approve.

## Skills

The agents can use skills from open source collections. They are not in this repo. If you press Install in "Team and skills", they are downloaded from their own repos, at the exact commits listed in `server/src/skills.ts`. It works without them too.

## Credits

The office and character art is from [pixel-agents](https://github.com/pablodelucca/pixel-agents) by Pablo De Lucca (MIT, the license is in `web/public/office/LICENSE-pixel-agents.txt`).

## License

MIT
