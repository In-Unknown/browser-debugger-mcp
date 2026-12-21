# Browser Debugger MCP

A powerful Model Context Protocol (MCP) server that provides comprehensive browser debugging capabilities using Playwright. This server enables AI assistants to interact with web pages programmatically, making it ideal for automated testing, web scraping, and browser automation tasks.

## Quick start

Use Node.js 22 or 24 LTS and npm on a desktop with a graphical session. The default `chrome` option opens Playwright's Chromium in a visible window. No personal configuration is required.

```sh
git clone https://github.com/In-Unknown/browser-debugger-mcp.git browser-debugger
cd browser-debugger
npm ci
npx playwright install chromium
npm run build
node -p "require('node:path').resolve('dist/index.js')"
```

The last command prints the absolute entry path. On Linux, if system libraries are missing, use `npx playwright install --with-deps chromium`. After pulling updates, rerun the install and build commands.

## Connect an MCP client

Use a stdio server with command `node` and the absolute entry path as its only argument. If the client cannot find Node, use the path printed by `node -p "process.execPath"`. Restart the client or reload MCP after editing the configuration.

For Codex, add this table to the user configuration. Replace the example path with the entry path printed above. On Windows, use forward slashes, e.g. `C:/projects/browser-debugger/dist/index.js`.

```toml
[mcp_servers.playwright_browser]
command = "node"
args = ["/absolute/path/to/browser-debugger/dist/index.js"]
```

For clients using JSON configuration:

```json
{
  "mcpServers": {
    "playwright_browser": {
      "command": "node",
      "args": ["/absolute/path/to/browser-debugger/dist/index.js"]
    }
  }
}
```

The client starts the server. A manual `npm start` waits for MCP messages on standard input.

### Verify the installation

Check that the client lists eight tools. Call `open_page` with `{"url":"about:blank"}`. Use the returned `id` as `pageId` in `console_execute` with `code` set to `1 + 1`. Expect `result: 2`. Finish with `close_page` for that ID.

### Optional Edge configuration

For a persistent profile, install Microsoft Edge and set `browser` to `edge`. The default dedicated profile lives in `.browser-data` in the project root. To customize it, create an untracked `browser-config.json` in the project root and set an absolute path to a dedicated profile.

```json
{
  "userDataDir": "/absolute/path/to/dedicated-edge-profile",
  "extensionPaths": [],
  "viewport": { "width": 1280, "height": 720 }
}
```

## Usage

### Available MCP Tools

#### Page Management

- **`open_page`**: Open a new web page
  - Parameters: `url`, `browser` (chrome/edge), `retryCount`, `includeScreenshot`, `suggestion`
  - Returns: Page information, load time, console logs, and metadata

- **`refresh_page`**: Refresh an existing page
  - Parameters: `pageId`, `waitUntil`, `timeout`, `includeScreenshot`, `suggestion`
  - Returns: Updated page information and load metrics

- **`close_page`**: Close one or all pages
  - Parameters: `pageId` (or "all"), `suggestion`
  - Returns: Success status and message

- **`list_pages`**: List all open pages
  - Parameters: `suggestion`
  - Returns: Array of page information with IDs and metadata

#### JavaScript execution

- `console_execute` takes `pageId` and `code`. It evaluates JavaScript once in the page context, supports top-level await and keeps variables until navigation.
- `get_console_history` takes `pageId` and returns up to 100 previous evaluations for that page.

#### Reading and interacting with a page

- `inspect_element` takes `pageId` and `selector`. The default JSON mode returns layout and styles. Use `format: "markdown"` for a structure preview with selectors. Use `format: "text"` to read rendered text, including loaded text below the viewport.
- `simulate_action` takes `pageId` and `action`. Available actions are `click`, `hover`, `fill`, `focus`, `waitFor`, `pressDown`, `moveTo`, `release`, `press`, `type` and `sequence`. Use `selector` for an element, `value` for text input and `timeout` for the wait in milliseconds. To wait for a result after a click, supply `waitForSelector`. If `actionPerformed` is true on timeout, inspect the page before retrying.

Call `inspect_element` with the following arguments, substituting the page ID:

```json
{
  "pageId": "PAGE_ID",
  "selector": "body",
  "format": "text",
  "includeLinks": true
}
```

Pass `nextCursor` back as `cursor` on the same page and selector until it is null. Text and links are batched independently. Set `maxChars` to 1-30000 (default 12000). On `CONTENT_CHANGED`, restart without the cursor. Load additional results on the site before reading them.

Use `includeScreenshot: true` with `open_page`, `refresh_page` or `inspect_element` for a PNG image content block. For element screenshots, use `screenshotScale` between 0 (exclusive) and 1 (inclusive).

#### Keyboard shortcuts and sequences

Use `action: "press"` with `key: "Enter"` or `key: "Ctrl+Shift+K"`. For consecutive shortcuts, pass an array. Each shortcut is released before the next one starts. This example clears the current field and moves focus to the next one:

```json
{"pageId": "PAGE_ID", "action": "press", "key": ["Ctrl+A", "Backspace", "Tab"]}
```

Use `action: "type"` with `value` to type at the caret. Optional `delay` sets milliseconds between characters. Keyboard actions use the current focus unless you specify a `selector`, which is focused once at the start.

To select the previous query, type a new one, submit and wait for the result in a single call to `simulate_action`:

```json
{
  "pageId": "PAGE_ID",
  "selector": "input[name=q]",
  "action": "sequence",
  "sequence": ["ControlOrMeta+A", {"text": "solar cells"}, "Enter"],
  "waitForSelector": "#results",
  "timeout": 10000
}
```

Each string taps one shortcut. For explicit key state, each group runs `up`, `down`, `press` or `text`, `delayMs`, then `waitForSelector`, in that order. This example holds Control across two shortcuts and releases Shift before the second:

```json
{
  "pageId": "PAGE_ID",
  "action": "sequence",
  "sequence": [
    {"down": ["Ctrl", "Shift"], "press": "K"},
    {"up": ["Shift"], "press": "J"},
    {"up": ["Ctrl"]}
  ]
}
```

Use `Plus` for the plus key in a chord. A sequence releases remaining held keys at the end or on failure. The default timeout is 5000 ms for the whole request. On error, check `phase`, `completedSteps`, `failedStep` (one-based when applicable) and `actionPerformed` before retrying. Earlier actions can already have changed the page. Keyboard events target web content, so system and browser UI shortcuts may not apply.

## Development

Run `npm run build` to compile TypeScript into `dist/`. Use `npm run dev` to compile and start the stdio server. Verify the build through the MCP client using the steps above.

## Framework Detection

The server automatically detects common frontend frameworks:
- React
- Vue
- Angular
- Svelte

Framework information is included in page metadata for enhanced debugging capabilities.

## Local Development Server Support

When connecting to local development servers (localhost), the server:
- Detects local dev server environment
- Identifies common port numbers (3000, 4200, 5173, etc.)
- Provides enhanced debugging context

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## Support

For issues, questions, or suggestions, please open an issue on GitHub.

## Acknowledgments

- Built with [Model Context Protocol](https://modelcontextprotocol.io/)
- Powered by [Playwright](https://playwright.dev/)
- Browser automation capabilities provided by Chrome DevTools Protocol
