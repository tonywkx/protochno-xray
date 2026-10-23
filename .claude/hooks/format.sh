#!/bin/sh
# PostToolUse: прогоняет Prettier по файлу, который Claude только что записал.
# Так форматирование не съедает итерации и не попадает в ревью.
file=$(jq -r '.tool_input.file_path // empty')
case "$file" in
  "$CLAUDE_PROJECT_DIR"/*) ;;
  *) exit 0 ;;
esac
cd "$CLAUDE_PROJECT_DIR" && npx --no-install prettier --write --ignore-unknown --log-level silent "$file"
exit 0
