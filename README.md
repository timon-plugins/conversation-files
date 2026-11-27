# Conversation files — Timon plugin

A widget that lists the files that only live in a Timon conversation (the HTML documents an agent
shows with `ui_render`), opens them in their own window or island, and downloads their source.

> Status: design only. See [PLAN.md](PLAN.md) (in French). The widget needs a small core hook,
> `useChatMission()`, to know which conversation is open; it will be proposed upstream first.

Licence: MIT.
