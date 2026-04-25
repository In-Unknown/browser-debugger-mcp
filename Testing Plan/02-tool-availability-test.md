## 一、工具可用性测试

### 测试目标
验证所有9个MCP工具都能正确响应

### 测试步骤

#### 1.1 列出所有工具
**调用：** `mcp_browser-debugger_list_pages`

**预期结果：**
- 返回 `{"total": 0, "pages": []}`
- 无错误抛出

#### 1.2 验证工具列表
**通过MCP客户端检查：**
- 以下8个工具都在工具列表中：
  1. `mcp_browser-debugger_open_page`
  2. `mcp_browser-debugger_refresh_page`
  3. `mcp_browser-debugger_close_page`
  4. `mcp_browser-debugger_list_pages`
  5. `mcp_browser-debugger_console_execute`
  6. `mcp_browser-debugger_get_console_history`
  7. `mcp_browser-debugger_inspect_element`
  8. `mcp_browser-debugger_simulate_action`

**通过标准：** 所有8个工具都能被正确调用

---