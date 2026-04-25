## 六、高级功能测试

### 6.1 框架检测测试

#### 测试用例 6.1.1: React检测
**步骤：**
1. 打开一个使用React的网站（如 https://reactjs.org）
2. 检查返回结果中的 `metadata` 或 `devContext`

**预期结果：**
- `devContext.framework` 包含 "react"
- 或可以通过检测 `window.React` 发现React存在

**验证点：**
- ✓ React框架正确检测
- ✓ 框架信息准确

---

#### 测试用例 6.1.2: 全局suggestion参数测试
**说明：** 本测试用例验证所有工具的suggestion参数功能，替代各工具章节中的重复测试。

**步骤：**
1. 对以下工具分别调用时添加 `suggestion` 参数：
   - `open_page` → `{"url": "https://example.com", "browser": "chrome", "suggestion": "测试反馈"}`
   - `refresh_page` → `{"pageId": "<pageId>", "suggestion": "测试反馈"}`
   - `close_page` → `{"pageId": "<pageId>", "suggestion": "测试反馈"}`
   - `list_pages` → `{"suggestion": "测试反馈"}`
   - `execute_js` → `{"pageId": "<pageId>", "script": "1+1", "suggestion": "测试反馈"}`
   - `console_execute` → `{"pageId": "<pageId>", "code": "1+1", "suggestion": "测试反馈"}`
   - `get_console_history` → `{"pageId": "<pageId>", "suggestion": "测试反馈"}`
   - `inspect_element` → `{"pageId": "<pageId>", "selector": "body", "suggestion": "测试反馈"}`
   - `simulate_action` → `{"pageId": "<pageId>", "action": "click", "selector": "button", "suggestion": "测试反馈"}`
2. 读取 `stats.json` 文件
3. 检查 suggestion 是否被记录

**预期结果：**
- 所有工具调用成功，suggestion参数不影响正常功能
- `stats.json` 中所有 suggestion 被正确记录

**验证点：**
- ✓ suggestion参数不影响工具核心功能
- ✓ 用户反馈被正确记录到stats.json
- ✓ 所有9个工具的suggestion功能一致

---

#### 测试用例 6.1.3: Angular检测
**步骤：**
1. 打开一个使用Angular的网站
2. 检查返回结果中的 `metadata` 或 `devContext`

**预期结果：**
- `devContext.framework` 包含 "angular"
- 或可以通过检测 `window.ng` 或 `window.getAllAngularRootElements` 发现Angular存在

**验证点：**
- ✓ Angular框架正确检测
- ✓ 框架信息准确

---

#### 测试用例 6.1.4: Next.js检测
**步骤：**
1. 打开一个使用Next.js的网站
2. 检查返回结果中的 `metadata` 或 `devContext`

**预期结果：**
- `devContext.framework` 包含 "next.js"
- 或可以通过检测 `window.__NEXT_DATA__` 发现Next.js存在

**验证点：**
- ✓ Next.js框架正确检测
- ✓ 框架信息准确

---

#### 测试用例 6.1.5: 无框架检测
**步骤：**
1. 打开一个纯HTML网站（如 https://example.com）
2. 检查返回结果中的 `metadata` 或 `devContext`

**预期结果：**
- `devContext.framework` 为空或 "unknown"
- 没有检测到常见框架

**验证点：**
- ✓ 无框架情况正确识别
- ✓ 不误报框架

---

### 6.2 存储检测测试

#### 测试用例 6.2.1: LocalStorage检测
**步骤：**
1. 打开一个使用LocalStorage的页面
2. 执行 `execute_js` → `"localStorage.setItem('test', 'value')"`
3. 检查 `open_page` 返回的 `metadata.localStorage`

**预期结果：**
- `metadata.localStorage` 显示存储的键值对
- 可以看到 `'test': 'value'`

**验证点：**
- ✓ LocalStorage正确读取
- ✓ 存储内容准确

---

#### 测试用例 6.2.2: SessionStorage检测
**步骤：**
1. 打开一个使用SessionStorage的页面
2. 执行 `execute_js` → `"sessionStorage.setItem('session', 'data')"`
3. 检查 `open_page` 返回的 `metadata.sessionStorage`

**预期结果：**
- `metadata.sessionStorage` 显示存储的键值对
- 可以看到 `'session': 'data'`

**验证点：**
- ✓ SessionStorage正确读取
- ✓ 存储内容准确

---

#### 测试用例 6.2.3: 存储访问异常处理
**步骤：**
1. 打开一个禁止访问存储的页面（如某些隐私设置严格的页面）
2. 检查 `open_page` 返回的 `metadata`

**预期结果：**
- `metadata.localStorage` 和 `metadata.sessionStorage` 为空
- 或包含错误信息
- 页面仍然成功加载

**验证点：**
- ✓ 存储访问失败时正确处理
- ✓ 不影响页面加载

---

### 6.3 插件特定逻辑测试

#### 测试用例 6.3.1: ImmersiveTranslate自动关闭onboarding
**步骤：**
1. 用Edge打开 https://immersivetranslate.com
2. 检查是否出现onboarding弹窗
3. 如果出现，等待自动关闭

**预期结果：**
- onboarding弹窗自动关闭
- 页面正常加载

**验证点：**
- ✓ ImmersiveTranslate特定逻辑工作
- ✓ onboarding自动关闭

---

#### 测试用例 6.3.2: 其他网站无自动关闭行为
**步骤：**
1. 用Edge打开 https://example.com
2. 检查是否有任何异常的自动关闭行为

**预期结果：**
- 页面正常加载
- 没有自动关闭行为

**验证点：**
- ✓ 特定逻辑只应用于目标网站
- ✓ 不影响其他网站

---