---
name: ticktick
description: Reference for this project's TickTick task list ("Permascape 3d"). Use whenever TickTick, the task list, the backlog or "my tasks" for this project are mentioned, so the list does not have to be looked up again.
---

# TickTick: "Permascape 3d" list

The owner tracks work on this repo in a TickTick list.

- **List name:** Permascape 3d
- **List (project) ID:** `6b0e7a553bad39bd76caed20`
- **Web link:** https://ticktick.com/webapp/#p/6b0e7a553bad39bd76caed20/tasks

## How to use it

- Use the list ID above directly. Do not list every TickTick project to find it.
- Reach TickTick through the `ticktick` MCP server (load its tools with ToolSearch,
  e.g. `select:mcp__ticktick__get_project_with_undone_tasks`). Useful tools:
  `get_project_with_undone_tasks` (open tasks in the list), `get_task_in_project`,
  `create_task` / `update_task` / `complete_task` with `projectId` set to the ID above.
  For unfamiliar calls, `mcp__ticktick__get_tool_details` gives the full docs.
- If the MCP is not connected, say so and share the web link. Do not guess tasks.
- Tasks there are product ideas and bugs for this fork. Before building one, check
  `README.md` and the code for an existing version of the feature, as `CLAUDE.md` asks.
- Only change tasks (complete, edit, delete) when the user asks.
