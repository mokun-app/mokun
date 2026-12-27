# Isolated HOME with a fake provider, so a test never touches real chats, settings or keys.
#   source test/env.sh <dir>
export HOME="$1/home"
export MOKUN_TUI_WORKSPACE="$1/project"
mkdir -p "$HOME/.config/mokun" "$HOME/Library/Application Support/mokun" "$MOKUN_TUI_WORKSPACE"
cat > "$HOME/Library/Application Support/mokun/provider-settings.json" <<JSON
{ "provider": "custom", "customProviderBaseUrl": "http://127.0.0.1:18765/v1", "customProviderApiKey": "test-key", "defaultModel": "fake-coder" }
JSON
mkdir -p "$HOME/.config/mokun" && cp "$HOME/Library/Application Support/mokun/provider-settings.json" "$HOME/.config/mokun/"
printf '# Demo project\n\nHello.\n' > "$MOKUN_TUI_WORKSPACE/README.md"
git -C "$MOKUN_TUI_WORKSPACE" init -q 2>/dev/null || true
git -C "$MOKUN_TUI_WORKSPACE" rev-parse -q --verify HEAD >/dev/null || {
  git -C "$MOKUN_TUI_WORKSPACE" add -A
  git -C "$MOKUN_TUI_WORKSPACE" -c user.name=Test -c user.email=test@example.com commit -qm start
}
