## 二、页面管理测试

### 2.1 打开页面测试

#### 测试用例 2.1.1: 全能型页面打开验证（浏览器选择·重试机制·参数测试）
**测试目标：** 验证 open_page 工具的核心功能、浏览器选择、重试机制和参数边界值。

**测试步骤：**

**步骤1：基本打开功能**
```json
{
  "url": "https://example.com",
  "retryCount": 0
}
```

**预期结果：**
- 返回包含 `id`、`url`、`finalUrl`、`status`、`statusText`、`title`、`loadTime`、`consoleLogs`、`errors` 字段
- `status` 为 200
- `loadTime` 大于 0
- `metadata` 包含 `viewport`、`userAgent`、`cookies`、`localStorage`、`sessionStorage`

---

**步骤2：浏览器参数测试**
```json
{
  "url": "https://example.com",
  "browser": "chrome"
}
```

```json
{
  "url": "https://example.com",
  "browser": "edge"
}
```

```json
{
  "url": "https://example.com"
}
```

**预期结果：**
- 调用1：使用Chrome浏览器（进程名：chrome）
- 调用2：使用Edge浏览器（进程名：msedge）
- 调用3：使用默认浏览器（chrome）

**验证点：**
- ✓ browser参数支持两种枚举值
- ✓ 默认值正确应用
- ✓ 进程验证确认浏览器类型，需要运行powershell测试命令

**进程验证命令：**
```powershell
Get-Process chrome | Select-Object Id, ProcessName, Path | Format-Table
Get-Process msedge | Select-Object Id, ProcessName, Path | Format-Table
```

---

**步骤3：重试机制测试**
```json
{
  "url": "https://example.com",
  "retryCount": 2
}
```

**预期结果：**
- 首次尝试成功或失败后，会进行重试
- 最多尝试 3 次（初始 + 2次重试）
- 如果成功，返回正常结果；如果失败，返回最后错误

**验证点：**
- ✓ 重试逻辑正常工作
- ✓ 重试次数正确

---

**步骤4：Edge持久化模式测试（仅Edge）**
```json
{
  "url": "https://example.com",
  "browser": "edge"
}
```

**预期结果：**
- Edge浏览器保持持久化状态
- 再次打开Edge页面时，会复用现有上下文
- 不会创建新的浏览器进程

**验证点：**
- ✓ Edge持久化模式正常工作
- ✓ 浏览器上下文被正确复用
- ✓ 不会产生多余进程

---

**步骤6：URL重定向测试**
```json
{
  "url": "https://httpbin.org/redirect/2"
}
```

**预期结果：**
- `url` 字段包含原始URL
- `finalUrl` 字段包含最终重定向后的URL
- `status` 为 200
- 重定向过程被正确跟踪

**验证点：**
- ✓ URL重定向被正确处理
- ✓ 原始URL和最终URL都被记录
- ✓ 页面成功加载

---

**步骤7：页面重用逻辑测试（about:blank）**
**测试目标：** 验证当浏览器上下文中只有一个about:blank页面时，系统会重用该页面而不是创建新页面。

**步骤：**
1. 确保没有打开的页面（调用 `close_page` → `{"pageId": "all"}`）
2. 调用 `open_page` → `{"url": "about:blank", "browser": "chrome"}`
3. 记录返回的 `pageId`（假设为 `pageId1`）
4. 调用 `open_page` → `{"url": "https://example.com", "browser": "chrome"}`
5. 检查返回的 `pageId` 是否与 `pageId1` 相同

**预期结果：**
- 第4步返回的 `pageId` 与 `pageId1` 相同，证明页面被重用
- 页面成功加载 `https://example.com`

**验证点：**
- ✓ about:blank 页面被重用而非创建新页面
- ✓ URL 正确更新为目标URL
- ✓ 页面状态正确

---

**步骤8：页面重用逻辑测试（edge://newtab）**
**测试目标：** 验证当浏览器上下文中只有一个edge://newtab页面时，系统会重用该页面。

**步骤：**
1. 确保没有打开的页面
2. 调用 `open_page` → `{"url": "about:blank", "browser": "edge"}`
3. 记录返回的 `pageId`（假设为 `pageId2`）
4. 调用 `open_page` → `{"url": "https://example.com", "browser": "edge"}`
5. 检查返回的 `pageId` 是否与 `pageId2` 相同

**预期结果：**
- 第4步返回的 `pageId` 与 `pageId2` 相同
- 页面成功加载

**验证点：**
- ✓ edge://newtab 页面被重用
- ✓ URL 正确更新

---

**综合验证点：**
- ✓ 返回格式正确
- ✓ 页面成功加载
- ✓ 控制台日志被捕获
- ✓ 元数据信息完整
- ✓ 浏览器选择功能正常
- ✓ 重试机制正常工作
- ✓ 截图参数正确响应
- ✓ Edge持久化模式正常
- ✓ URL重定向正确处理
- ✓ about:blank 页面重用逻辑正常
- ✓ edge://newtab 页面重用逻辑正常

---

#### 测试用例 2.1.2: 本地开发服务器与框架检测（React·Vue·Angular·Svelte）
**测试目标：** 验证 open_page 工具对本地开发服务器的识别能力，以及对常见前端框架的自动检测功能。

**测试步骤：**

**步骤1：本地开发服务器识别测试**

**1.1 localhost 检测测试**
```json
{
  "url": "http://localhost:3000"
}
```

**预期结果：**
- 如果本地服务器运行，页面成功打开
- `devContext.isLocalDevServer` 为 `true`
- `devContext.port` 为 "3000"

**验证点：**
- ✓ localhost 检测正确
- ✓ 能识别本地开发服务器
- ✓ 端口信息正确

---

**1.2 127.0.0.1 检测测试**
```json
{
  "url": "http://127.0.0.1:8080"
}
```

**预期结果：**
- 如果本地服务器运行，页面成功打开
- `devContext.isLocalDevServer` 为 `true`
- `devContext.port` 为 "8080"

**验证点：**
- ✓ 127.0.0.1 检测正确
- ✓ 能识别本地开发服务器
- ✓ 端口信息正确

---

**1.3 非本地服务器检测测试**
```json
{
  "url": "https://example.com"
}
```

**预期结果：**
- 页面成功打开
- `devContext.isLocalDevServer` 为 `false` 或不存在
- `devContext.port` 不存在或不为开发端口

**验证点：**
- ✓ 非本地服务器检测正确
- ✓ 不会误判外部服务器

---

**1.4 开发端口检测测试**
```json
{
  "url": "http://localhost:3000"
}
```

**预期结果：**
- 如果本地服务器运行，页面成功打开
- `metadata.devPort` 为 "3000"

**验证点：**
- ✓ 端口提取正确

---

**1.5 非开发服务器不记录端口测试**
```json
{
  "url": "https://example.com:443"
}
```

**预期结果：**
- 页面成功打开
- `metadata.devPort` 不存在

**验证点：**
- ✓ 仅对本地服务器记录端口

---

**步骤2：React框架检测测试**
**前置准备：** 启动一个React开发服务器（如 `npm start`）

```json
{
  "url": "http://localhost:3000"
}
```

**预期结果：**
- `devContext.detectedFrameworks` 包含 `["React"]`
- `devContext.frameworkVersions` 包含React版本信息
- 返回结果中包含框架特定的元数据

**验证点：**
- ✓ React框架被正确检测
- ✓ React版本信息正确
- ✓ 框架元数据完整

---

**步骤3：Vue框架检测测试**
**前置准备：** 启动一个Vue开发服务器（如 `npm run dev`）

```json
{
  "url": "http://localhost:5173"
}
```

**预期结果：**
- `devContext.detectedFrameworks` 包含 `["Vue"]`
- `devContext.frameworkVersions` 包含Vue版本信息

**验证点：**
- ✓ Vue框架被正确检测
- ✓ Vue版本信息正确

---

**步骤4：Angular框架检测测试**
**前置准备：** 启动一个Angular开发服务器（如 `ng serve`）

```json
{
  "url": "http://localhost:4200"
}
```

**预期结果：**
- `devContext.detectedFrameworks` 包含 `["Angular"]`
- `devContext.frameworkVersions` 包含Angular版本信息

**验证点：**
- ✓ Angular框架被正确检测
- ✓ Angular版本信息正确

---

**步骤5：Svelte框架检测测试**
**前置准备：** 启动一个Svelte开发服务器（如 `npm run dev`）

```json
{
  "url": "http://localhost:5173"
}
```

**预期结果：**
- `devContext.detectedFrameworks` 包含 `["Svelte"]`
- `devContext.frameworkVersions` 包含Svelte版本信息

**验证点：**
- ✓ Svelte框架被正确检测
- ✓ Svelte版本信息正确

---

**步骤6：多框架混合页面测试**
**前置准备：** 启动一个使用多个框架的项目（如React + jQuery）

```json
{
  "url": "http://localhost:3000"
}
```

**预期结果：**
- `devContext.detectedFrameworks` 包含 `["React", "jQuery"]`
- 多个框架都被正确识别

**验证点：**
- ✓ 多个框架都能被检测
- ✓ 框架列表按优先级排序

---

**步骤7：无框架页面测试**
```json
{
  "url": "https://example.com"
}
```

**预期结果：**
- `devContext.detectedFrameworks` 为空数组或 `undefined`
- 不会误报框架

**验证点：**
- ✓ 无框架时不会产生误报
- ✓ 返回结果正确处理无框架情况

---

**综合验证点：**
- ✓ 本地开发服务器正确识别
- ✓ 端口信息准确
- ✓ React框架检测准确
- ✓ Vue框架检测准确
- ✓ Angular框架检测准确
- ✓ Svelte框架检测准确
- ✓ 多框架混合页面正确处理
- ✓ 无框架页面不会误报

---

#### 测试用例 2.1.3: 打开不存在的页面（错误处理）
**调用：**
```json
{
  "url": "https://this-domain-does-not-exist-12345.com",
  "retryCount": 0
}
```

**预期结果：**
- 返回结果中包含 `error` 字段
- 或者 `status` 为错误状态（如0或404）
- 不会导致MCP服务器崩溃

**验证点：**
- ✓ 错误被正确处理
- ✓ 返回错误信息
- ✓ 服务器保持运行

---

#### 测试用例 2.1.4: 打开多个页面
**顺序调用：**
1. `open_page` → `https://example.com`
2. `open_page` → `https://example.org`
3. `open_page` → `https://example.net`

**然后调用：** `list_pages`

**预期结果：**
- `list_pages` 返回包含3个页面的数组
- 三个页面都有唯一的 `id`
- 每个 `age` 值不同（反映打开时间）

**验证点：**
- ✓ 可以同时打开多个页面
- ✓ 每个页面有唯一ID
- ✓ 时间信息正确
- ✓ 多页面管理正确

---

##### 测试用例 2.1.4.1: 已关闭页面自动清理
**测试目标：** 验证当页面被关闭时，系统自动从内存中移除。

**步骤：**
1. 调用 `open_page` → `{"url": "https://example.com"}` 并记录返回的 pageId
2. 调用 `close_page` → `{"pageId": "<pageId>"}` 关闭页面
3. 调用 `list_pages` 检查页面列表
4. 验证已关闭的页面不在列表中

**预期结果：**
- 已关闭的页面不在列表中
- `list_pages` 返回的总数减少
- 系统自动清理了关闭的页面

**验证点：**
- ✓ 已关闭页面自动清理
- ✓ 内存管理正确
- ✓ 页面状态维护正常

---

#### 测试用例 2.1.5: 相同URL警告与错误功能测试 (重要，已更新)
**测试目标：** 验证当打开多个相同URL的页面时，系统会触发警告信息和错误。

**步骤：**
1. 调用 `open_page` → `https://example.com` （第一次，记录返回结果）
2. 调用 `open_page` → `https://example.com` （第二次，记录返回结果）
3. 调用 `open_page` → `https://example.com` （第三次，记录返回结果）
4. 调用 `open_page` → `https://example.com` （第四次，记录返回结果）

**预期结果：**
- 第一次调用：返回结果中 `info` 字段为 `undefined` 或不存在，`error` 字段为空
- 第二次调用：返回结果中 `info` 字段包含警告信息，提示已有2个相同URL的页面，`error` 字段为空
- 第三次调用：返回结果中 `error` 字段包含错误信息："Duplicate URL detected: You have opened >= 3 pages with the same URL. Please use refresh_page instead or close redundant pages."，`errorCode` 字段为 `'DUPLICATE_URL'`
- 第四次调用：同样返回错误信息和 `errorCode: 'DUPLICATE_URL'`

**验证点：**
- ✓ 第一次打开相同URL时不显示警告或错误
- ✓ 第二次打开相同URL时触发警告：`You have created 2 identical pages with this URL...`
- ✓ 第三次打开相同URL时触发错误，包含完整的错误信息
- ✓ `errorCode` 字段正确设置为 `'DUPLICATE_URL'`
- ✓ 错误信息中包含建议使用 `refresh_page` 工具的提示
- ✓ 错误信息和警告信息不影响页面正常打开
- ✓ URL归一化处理正确（例如：http://example.com 和 https://example.com 被视为相同）

**补充说明：** 此功能在 [PageManager.ts#L673](../src/PageManager.ts#L673) 实现，用于提醒用户避免重复打开相同URL的页面，建议使用刷新功能替代。当相同URL数量>=3时，返回错误信息而非警告。

---

#### 测试用例 2.1.6: 页面数量中文警告功能（新增）
**测试目标：** 验证当打开页面数量达到或超过5个时，系统会显示中文警告信息。

**步骤：**
1. 调用 `open_page` → `https://example1.com` （第一次，记录返回结果）
2. 调用 `open_page` → `https://example2.com` （第二次，记录返回结果）
3. 调用 `open_page` → `https://example3.com` （第三次，记录返回结果）
4. 调用 `open_page` → `https://example4.com` （第四次，记录返回结果）
5. 调用 `open_page` → `https://example5.com` （第五次，记录返回结果）

**预期结果：**
- 前4次调用：返回结果中 `info` 字段为 `undefined` 或不存在
- 第五次调用：返回结果中 `info` 字段包含中文警告："除非你必要的需要所有的页面，否则请关闭不必要的页面"
- 第六次及以后调用：继续显示相同的中文警告

**验证点：**
- ✓ 前4个页面打开时不显示警告
- ✓ 第5个页面打开时触发中文警告
- ✓ 中文警告文本准确："除非你必要的需要所有的页面，否则请关闭不必要的页面"
- ✓ 警告信息不影响页面正常打开
- ✓ 关闭页面后再次打开，计数正确更新

**补充说明：** 此功能在 [PageManager.ts#L714](../src/PageManager.ts#L714) 实现，用于提醒用户页面数量过多可能影响性能，建议关闭不必要的页面。

---

#### 测试用例 2.1.7: Edge持久化模式与插件自动清理（VPN扩展·沉浸式翻译）
**测试目标：** 验证 Edge 浏览器的持久化模式、插件自动清理功能，以及与外部网站的交互（immersivetranslate.com）。

**测试步骤：**

**步骤1：Edge持久化模式基础测试**
```json
{
  "url": "https://example.com",
  "browser": "edge"
}
```

**预期结果：**
- Edge浏览器以持久化模式启动
- 浏览器上下文被保存，可以重复使用
- 不会为每个页面创建新的浏览器进程

**验证点：**
- ✓ Edge持久化模式正常工作
- ✓ 浏览器上下文被正确复用
- ✓ 不会产生多余进程

---

**步骤2：Edge插件加载测试**
**前置步骤：** 确保Edge浏览器已安装扩展（如VPN扩展）

```json
{
  "url": "https://www.google.com",
  "browser": "edge"
}
```

**预期结果：**
- Edge浏览器加载时自动加载已安装的扩展
- 扩展图标在浏览器工具栏中可见
- 扩展功能正常工作（如VPN连接）

**验证点：**
- ✓ Edge扩展自动加载
- ✓ 扩展功能正常
- ✓ 持久化模式保留扩展状态

---

**步骤3：插件自动清理测试**
**前置步骤：** 打开多个Edge页面，然后关闭所有页面

```json
{
  "pageId": "all"
}
```

**预期结果：**
- 所有Edge页面被关闭
- 浏览器进程仍然运行（持久化模式）
- 扩展状态保持不变

**验证点：**
- ✓ 页面关闭不影响浏览器进程
- ✓ 持久化模式正确维护
- ✓ 扩展状态保持

---

**步骤4：immersivetranslate.com自动关闭弹窗测试**
**测试目标：** 验证访问 immersivetranslate.com 时，插件自动关闭 onboarding 弹窗的功能。

**前置准备：** 使用Edge浏览器访问 immersivetranslate.com

```json
{
  "url": "https://immersivetranslate.com",
  "browser": "edge"
}
```

**预期结果：**
- 页面成功加载
- onboarding 弹窗被自动关闭
- 页面可以直接使用，无需手动关闭弹窗

**验证点：**
- ✓ onboarding 弹窗被自动检测
- ✓ 弹窗自动关闭功能正常工作
- ✓ 页面功能不受影响

**补充说明：** 此功能在插件特定逻辑中实现，用于自动处理 immersivetranslate.com 的 onboarding 弹窗，提升用户体验。

---

**步骤5：Chrome与Edge持久化对比测试**
**Chrome测试：**
```json
{
  "url": "https://example.com",
  "browser": "chrome"
}
```

**Edge测试：**
```json
{
  "url": "https://example.com",
  "browser": "edge"
}
```

**预期结果：**
- Chrome：每次打开可能创建新上下文（非持久化）
- Edge：复用现有上下文（持久化模式）
- Edge扩展状态保持，Chrome扩展状态不保持

**验证点：**
- ✓ Chrome非持久化模式正常
- ✓ Edge持久化模式正常
- ✓ 两种模式的区别明显

---

**综合验证点：**
- ✓ Edge持久化模式正常工作
- ✓ 浏览器上下文被正确复用
- ✓ 不会产生多余进程
- ✓ Edge扩展自动加载
- ✓ 扩展功能正常
- ✓ 持久化模式保留扩展状态
- ✓ 页面关闭不影响浏览器进程
- ✓ immersivetranslate.com onboarding弹窗自动关闭
- ✓ Chrome与Edge持久化模式对比正确

---

#### 测试用例 2.1.8: Edge登录状态持久化完整测试（强制执行）
**测试目标：** 验证 Edge 浏览器的登录状态在完全关闭浏览器后依然保持，而 Chrome 浏览器的登录状态在关闭后会丢失。

**测试步骤：**

**第一轮测试 - Edge登录状态保持**

**步骤1：Edge首次登录测试**
```json
{
  "url": "https://github.com",
  "browser": "edge"
}
```

**操作：**
1. 等待页面加载完成
2. 使用 `simulate_action` 工具点击登录按钮
3. 填写登录信息（用户名和密码）
4. 提交登录表单
5. 等待登录成功，记录登录状态

**预期结果：**
- 页面成功加载
- 登录表单可见
- 登录成功后页面显示用户信息
- Cookie被正确设置

**验证点：**
- ✓ 登录操作成功
- ✓ 登录状态正确保存
- ✓ Cookie设置正确

---

**步骤2：Edge完全关闭浏览器**
```json
{
  "pageId": "all"
}
```

**预期结果：**
- 所有Edge页面被关闭
- Edge浏览器进程保持运行（持久化模式）
- 登录状态被保存

**验证点：**
- ✓ 所有页面正确关闭
- ✓ 浏览器进程保持运行
- ✓ 登录状态被持久化

---

**步骤3：Edge重新打开验证登录状态**
```json
{
  "url": "https://github.com",
  "browser": "edge"
}
```

**预期结果：**
- 页面加载完成
- 无需重新登录，直接显示已登录状态
- 用户信息显示正确
- 之前的登录Cookie被保留

**验证点：**
- ✓ 登录状态被保持
- ✓ 无需重新登录
- ✓ Cookie持久化正确
- ✓ Edge持久化模式工作正常

---

**第二轮测试 - Edge登录状态再次验证**

**步骤4：Edge再次完全关闭浏览器**
```json
{
  "pageId": "all"
}
```

**预期结果：**
- 所有Edge页面被关闭
- Edge浏览器进程仍然保持运行

**验证点：**
- ✓ 完全关闭成功
- ✓ 持久化状态保持

---

**步骤5：Edge第三次打开验证登录状态**
```json
{
  "url": "https://github.com",
  "browser": "edge"
}
```

**预期结果：**
- 页面加载完成
- 仍然保持登录状态
- 无需重新登录

**验证点：**
- ✓ 登录状态持续保持
- ✓ 多次关闭后仍然有效
- ✓ Edge持久化模式稳定

---

**对比测试 - Chrome非持久化验证**

**步骤6：Chrome首次登录测试**
```json
{
  "url": "https://github.com",
  "browser": "chrome"
}
```

**操作：**
1. 等待页面加载完成
2. 使用 `simulate_action` 工具点击登录按钮
3. 填写登录信息（用户名和密码）
4. 提交登录表单
5. 等待登录成功，记录登录状态

**预期结果：**
- 页面成功加载
- 登录操作成功
- 登录状态显示正确

**验证点：**
- ✓ Chrome登录操作成功
- ✓ 登录状态正常显示

---

**步骤7：Chrome完全关闭浏览器**
```json
{
  "pageId": "all"
}
```

**预期结果：**
- 所有Chrome页面被关闭
- Chrome浏览器进程被终止（非持久化模式）
- 登录状态丢失

**验证点：**
- ✓ 所有页面正确关闭
- ✓ Chrome进程被终止
- ✓ 登录状态被清除

---

**步骤8：Chrome重新打开验证登录状态丢失**
```json
{
  "url": "https://github.com",
  "browser": "chrome"
}
```

**预期结果：**
- 页面加载完成
- 显示未登录状态
- 需要重新登录
- 之前的登录Cookie丢失

**验证点：**
- ✓ 登录状态已丢失
- ✓ 需要重新登录
- ✓ Chrome非持久化模式工作正常
- ✓ Cookie未被保存

---

**综合验证点：**
- ✓ Edge持久化模式正确保存登录状态
- ✓ Edge在完全关闭浏览器后登录状态仍然保持
- ✓ Edge在多次完全关闭后登录状态持续有效
- ✓ Chrome非持久化模式不保存登录状态
- ✓ Chrome在关闭浏览器后登录状态丢失
- ✓ 两种浏览器的持久化特性差异明显
- ✓ 登录状态的持久化行为符合预期

**补充说明：** 此测试用例通过两次完整的浏览器关闭和重新打开流程，验证了Edge浏览器的持久化特性和Chrome浏览器的非持久化特性。测试使用 `{"pageId": "all"}` 来完全关闭浏览器，确保测试的完整性和准确性。

---

#### 测试用例 2.1.9: 多网站持久化登录完整测试（用户交互模式）
**测试目标：** 验证多个网站（站酷、GitHub、其他网站）的登录状态在完全关闭浏览器后依然保持，采用用户交互模式进行登录操作。

**测试策略：**
1. **执行顺序**：必须先打开页面检查登录状态，根据检查结果决定后续流程
2. **状态判断**：
   - 如果首次打开即显示已登录状态，直接测试持久化功能
   - 如果首次打开显示未登录状态，必须启动人工登录流程
3. **人工登录流程**：
   - 必须调用AskUserQuestion工具提问，提供两个选项：
     1. "我已完成登录操作"
     2. "我点错了，需要重新登录"
   - 如果用户选择"点错了"，必须再次调用AskUserQuestion工具，直到用户选择"已完成登录操作"
   - 等待用户完成登录操作，给用户足够的时间进行登录
4. **工具依赖**：
   - 测试必须使用AskUserQuestion工具进行人工登录，最优先，如果你能提问必须执行提问。
   - 如果无法调用AskUserQuestion工具，应先暂时立即终止测试，要求上级AI调用AskUserQuestion工具，等AI提问并完成之后要求他重新调用你并继续操作.
5. **完整验证流程**：登录完成后，必须关闭浏览器，然后重新打开浏览器对应的页面，检查登录状态是否保持
6. **多网站覆盖**：必须测试所有列出的网站（站酷、花瓣、GitHub等），确保持久化功能的通用性

**测试网站列表：**
1. 站酷：https://www.zcool.com.cn
2. 花瓣：https://huaban.com
3. GitHub：https://github.com
4. 可选：其他支持登录的网站（如掘金、知乎等）

**测试流程（每个网站独立执行）：**

**步骤1：打开目标网站并检查登录状态**
```json
{
  "url": "https://www.zcool.com.cn",
  "browser": "edge"
}
```

**验证首次打开登录状态：**
```json
{
  "pageId": "<pageId>",
  "script": "document.querySelector('.user-avatar, .user-name, [class*=\"user\"], [class*=\"login\"]').textContent"
}
```

**预期结果：**
- 页面成功加载
- 如果已登录：显示用户信息（用户名、头像等）
- 如果未登录：显示登录按钮或登录提示

**验证点：**
- ✓ 页面加载成功
- ✓ 登录状态检查正确

---

**步骤2：根据登录状态执行不同操作**

**情况A：首次打开即显示已登录状态**
**操作：**
- 直接跳到步骤3（关闭浏览器）
- 不需要调用AskUserQuestion工具

**预期结果：**
- 无需用户操作
- 登录状态已存在

**验证点：**
- ✓ 网站支持持久化登录
- ✓ 登录状态保持有效

---

**情况B：首次打开显示未登录状态**
**操作：**
1. 调用AskUserQuestion工具，提示用户完成登录：
```json
{
  "question": "请在浏览器中完成站酷网站的登录操作，登录完成后请选择对应的选项。",
  "options": [
    "我已完成登录操作",
    "我点错了，需要重新登录"
  ]
}
```

2. 等待用户选择：
   - 如果用户选择"我已完成登录操作"，继续步骤2.1
   - 如果用户选择"我点错了，需要重新登录"，重新调用AskUserQuestion工具

3. 用户选择"我已完成登录操作"后，验证登录状态：
```json
{
  "pageId": "<pageId>",
  "script": "document.querySelector('.user-avatar, .user-name, [class*=\"user\"]').textContent"
}
```

**预期结果：**
- AskUserQuestion工具正常调用
- 用户成功完成登录操作
- 页面显示已登录状态
- 用户信息正确显示

**验证点：**
- ✓ 用户交互流程正确
- ✓ 登录操作成功
- ✓ 登录状态正确保存

---

**步骤3：验证登录状态**
```json
{
  "pageId": "<pageId>",
  "script": "document.cookie"
}
```

**预期结果：**
- 返回完整的Cookie信息
- 包含登录相关的Cookie（如session、token等）

**验证点：**
- ✓ Cookie正确设置
- ✓ 登录Cookie存在

---

**步骤4：完全关闭浏览器**
```json
{
  "pageId": "all"
}
```

**预期结果：**
- 所有Edge页面被关闭
- Edge浏览器进程保持运行（持久化模式）
- 登录状态被保存

**验证点：**
- ✓ 所有页面正确关闭
- ✓ 浏览器进程保持运行
- ✓ 登录状态被持久化

---

**步骤5：等待5-10秒**
- 确保浏览器完全关闭
- 等待持久化状态稳定

---

**步骤6：重新打开同一网站**
```json
{
  "url": "https://www.zcool.com.cn",
  "browser": "edge"
}
```

**预期结果：**
- 页面加载完成
- 无需重新登录，直接显示已登录状态
- 用户信息显示正确
- 之前的登录Cookie被保留

**验证点：**
- ✓ 登录状态被保持
- ✓ 无需重新登录
- ✓ Cookie持久化正确
- ✓ Edge持久化模式工作正常

---

**步骤7：验证Cookie保持**
```json
{
  "pageId": "<pageId>",
  "script": "document.cookie"
}
```

**预期结果：**
- 返回的Cookie与步骤3一致
- 登录相关的Cookie仍然存在

**验证点：**
- ✓ Cookie保持完整
- ✓ 登录Cookie未被清除

---

**步骤8：验证用户登录状态**
```json
{
  "pageId": "<pageId>",
  "script": "document.querySelector('.user-avatar, .user-name, [class*=\"user\"]').textContent"
}
```

**预期结果：**
- 显示用户信息（用户名、头像等）
- 登录状态与步骤2保持一致

**验证点：**
- ✓ 用户登录状态保持
- ✓ 用户信息正确显示

---

**步骤9：重复测试（可选）**
- 重复步骤4-步骤8，验证多次关闭后登录状态仍然保持

**预期结果：**
- 多次关闭后登录状态仍然有效
- 持久化功能稳定可靠

**验证点：**
- ✓ 持久化功能稳定性
- ✓ 多次测试结果一致

---

**其他网站测试：**
- 对花瓣、GitHub等其他网站重复上述步骤1-步骤9
- 每个网站独立测试，确保持久化功能的通用性

---

**综合验证点：**
- ✓ 首次打开时正确检测登录状态
- ✓ AskUserQuestion工具正确调用和响应
- ✓ 用户登录操作流程顺畅
- ✓ Edge持久化模式正确保存登录状态
- ✓ 完全关闭浏览器后登录状态仍然保持
- ✓ Cookie持久化正确
- ✓ 用户信息保持完整
- ✓ 多个网站持久化功能均正常
- ✓ 持久化功能稳定可靠

**注意事项：**
1. AskUserQuestion工具的两个选项必须清晰明确，避免用户混淆
2. 如果用户选择"点错了"，需要重新调用AskUserQuestion工具，直到用户选择"已完成登录操作"
3. 每个网站测试完成后，建议清理相关页面，避免影响后续测试
4. 测试过程中需要确保Edge浏览器以持久化模式运行
5. 建议按照网站列表顺序依次测试，确保测试的系统性和完整性
6. 必须使用AskUserQuestion工具进行人工登录操作，对于每个网站需要修改问题文本中的网站名称，并确保测试所有列出的网站（站酷、花瓣、GitHub等）
7. **强制工具依赖**：如果测试过程中无法调用AskUserQuestion工具，必须立即终止测试，并向用户报告需要上级AI调用AskUserQuestion工具来完成测试

**补充说明：** 此测试用例采用用户交互模式，通过AskUserQuestion工具引导用户完成登录操作，解决了AI无法自动登录的问题。测试覆盖了多个网站，验证了持久化登录功能的通用性和稳定性。首次打开即显示已登录状态的情况也被纳入测试，确保各种场景都能正确处理。

---

### 2.2 刷新页面测试

#### 测试用例 2.2.1: 刷新有效页面
**前置步骤：** 先打开一个页面，记录返回的 `pageId`

**调用：**
```json
{
  "pageId": "<刚才打开的pageId>",
  "waitUntil": "domcontentloaded",
  "timeout": 30000,
  "includeScreenshot": false
}
```

**预期结果：**
- 返回 `success: true`
- `loadTime` 大于 0
- `reloadedAt` 时间戳为当前时间
- `url` 和 `finalUrl` 与刷新前一致

**验证点：**
- ✓ 页面成功刷新
- ✓ 加载时间合理
- ✓ URL保持一致

---

#### 测试用例 2.2.2: 使用不同的waitUntil参数
**分别调用：**
1. `waitUntil: "load"`
2. `waitUntil: "domcontentloaded"`
3. `waitUntil: "networkidle"`

**预期结果：**
- 所有调用都成功
- 不同参数下 `loadTime` 可能不同
- `networkidle` 通常需要更长时间，但更可靠

**验证点：**
- ✓ 所有waitUntil值都支持
- ✓ 行为符合预期

---

#### 测试用例 2.2.3: includeScreenshot参数测试
**前置步骤：** 打开一个页面

**分别调用：**
1. `refresh_page` with `includeScreenshot: false`
2. `refresh_page` with `includeScreenshot: true`

**预期结果：**
- 第一次调用：不包含 `screenshot` 字段或值为空
- 第二次调用：包含 `screenshot` 字段（Base64编码的PNG图片）

**验证点：**
- ✓ includeScreenshot: false 不返回截图
- ✓ includeScreenshot: true 返回有效的Base64截图
- ✓ 截图内容正确显示页面当前状态

---

#### 测试用例 2.2.4: timeout参数测试
**调用：**
```json
{
  "pageId": "<pageId>",
  "timeout": 1000
}
```

**预期结果：**
- 正常情况下应该成功
- 如果页面加载超过1秒，可能超时

**验证点：**
- ✓ timeout参数生效
- ✓ 超时错误处理正确

---

#### 测试用例 2.2.5: 刷新不存在的页面（错误处理）
**调用：**
```json
{
  "pageId": "non-existent-page-id"
}
```

**预期结果：**
- 返回 `success: false`
- 包含错误信息
- 不会导致崩溃

**验证点：**
- ✓ 错误处理正确

---

### 2.3 关闭页面测试

#### 测试用例 2.3.1: 关闭单个页面
**前置步骤：** 打开一个页面，记录 `pageId`

**调用：**
```json
{
  "pageId": "<要关闭的pageId>"
}
```

**然后调用：** `list_pages`

**预期结果：**
- 返回 `success: true`
- `list_pages` 中该页面不再存在
- 页面总数减少1

**验证点：**
- ✓ 页面成功关闭
- ✓ 页面列表正确更新

---

#### 测试用例 2.3.2: 关闭所有页面
**前置步骤：** 打开多个页面

**调用：**
```json
{
  "pageId": "all"
}
```

**然后调用：** `list_pages`

**预期结果：**
- 返回成功消息
- 对于 Chrome：`list_pages` 返回空数组
- 对于 Edge：`list_pages` 返回包含1个页面的数组（自动补位的新页面）
- 浏览器上下文被维护（Edge）或清理（Chrome）

**验证点：**
- ✓ 所有页面被关闭
- ✓ Chrome 浏览器上下文重置
- ✓ Edge 自动补位新页面以维持上下文（防止浏览器进程退出）

---

#### 测试用例 2.3.3: 关闭不存在的页面（错误处理）
**调用：**
```json
{
  "pageId": "non-existent-page-id"
}
```

**预期结果：**
- 返回 `success: false`
- 包含错误消息说明页面未找到

**验证点：**
- ✓ 错误处理正确

---

### 2.4 列出页面测试

#### 测试用例 2.4.1: 列出空页面列表
**前置步骤：** 确保所有页面已关闭

**调用：** `list_pages`

**预期结果：**
- 返回 `{"total": 0, "pages": []}`

**验证点：**
- ✓ 空列表正确返回

---

#### 测试用例 2.4.2: 列出多个页面
**前置步骤：** 打开3-5个不同页面

**调用：** `list_pages`

**预期结果：**
- `total` 值与打开的页面数一致
- 每个页面包含 `id`、`url`、`openedAt`、`age` 字段
- `age` 值反映页面打开后的时间

**验证点：**
- ✓ 所有页面都被列出
- ✓ 信息完整准确

---

#### 测试用例 2.4.3: 页面自动清理
**前置步骤：** 
1. 打开几个页面
2. 手动关闭浏览器（模拟浏览器崩溃）
3. 等待几秒

**调用：** `list_pages`

**预期结果：**
- 已关闭的页面被自动清理
- 只返回仍然存在的页面

**验证点：**
- ✓ 自动清理机制工作

---

### 2.5 全面网站测试（强制执行）
**测试目标：** 验证open_page工具在各种真实网站上的兼容性和稳定性，确保能够正确处理不同类型的网站。

#### 测试用例 2.5.1: 国内网站基础覆盖测试
**测试步骤：**

**搜索引擎测试：**
```json
{
  "url": "https://www.baidu.com",
  "browser": "chrome"
}
```

**预期结果：**
- 页面成功加载，`status` 为 200
- 搜索框元素可以被定位和操作
- 页面结构正确，无JS错误
- 返回的元数据包含正确的网站信息

```json
{
  "url": "https://cn.bing.com",
  "browser": "chrome"
}
```

```json
{
  "url": "https://www.sogou.com",
  "browser": "chrome"
}
```

**设计平台测试：**
```json
{
  "url": "https://huaban.com",
  "browser": "chrome"
}
```

```json
{
  "url": "https://www.zcool.com.cn",
  "browser": "chrome"
}
```

```json
{
  "url": "https://ui.cn",
  "browser": "chrome"
}
```

**社交媒体测试：**
```json
{
  "url": "https://weibo.com",
  "browser": "chrome"
}
```

```json
{
  "url": "https://zhihu.com",
  "browser": "chrome"
}
```

```json
{
  "url": "https://www.bilibili.com",
  "browser": "chrome"
}
```

**电商平台测试：**
```json
{
  "url": "https://www.taobao.com",
  "browser": "chrome"
}
```

```json
{
  "url": "https://www.jd.com",
  "browser": "chrome"
}
```

```json
{
  "url": "https://www.pinduoduo.com",
  "browser": "chrome"
}
```

**技术社区测试：**
```json
{
  "url": "https://juejin.cn",
  "browser": "chrome"
}
```

```json
{
  "url": "https://www.csdn.net",
  "browser": "chrome"
}
```

```json
{
  "url": "https://www.oschina.net",
  "browser": "chrome"
}
```

**新闻门户测试：**
```json
{
  "url": "https://news.sina.com.cn",
  "browser": "chrome"
}
```

```json
{
  "url": "https://news.163.com",
  "browser": "chrome"
}
```

```json
{
  "url": "https://news.qq.com",
  "browser": "chrome"
}
```

**验证点：**
- ✓ 所有国内网站都能成功打开
- ✓ 页面加载时间合理
- ✓ 控制台无关键错误
- ✓ DOM结构完整可访问
- ✓ 元数据信息正确

---

#### 测试用例 2.5.2: 国外网站持久化模式测试
**测试目标：** 使用Edge持久化模式访问国外网站，验证扩展状态保持和VPN连接功能。

**技术网站测试：**
```json
{
  "url": "https://github.com",
  "browser": "edge"
}
```

```json
{
  "url": "https://stackoverflow.com",
  "browser": "edge"
}
```

```json
{
  "url": "https://developer.mozilla.org",
  "browser": "edge"
}
```

**社交媒体测试：**
```json
{
  "url": "https://twitter.com",
  "browser": "edge"
}
```

```json
{
  "url": "https://reddit.com",
  "browser": "edge"
}
```

```json
{
  "url": "https://linkedin.com",
  "browser": "edge"
}
```

**新闻媒体测试：**
```json
{
  "url": "https://cnn.com",
  "browser": "edge"
}
```

```json
{
  "url": "https://bbc.com",
  "browser": "edge"
}
```

```json
{
  "url": "https://theverge.com",
  "browser": "edge"
}
```

**其他测试：**
```json
{
  "url": "https://youtube.com",
  "browser": "edge"
}
```

```json
{
  "url": "https://wikipedia.org",
  "browser": "edge"
}
```

**预期结果：**
- 页面成功加载（依赖VPN扩展）
- 扩展状态保持正常
- 页面功能完整可用
- Cookie和登录状态保持

**验证点：**
- ✓ 国外网站通过VPN成功访问
- ✓ Edge持久化模式正常工作
- ✓ 扩展状态正确保持
- ✓ 页面交互无障碍
- ✓ 网络请求成功

---

#### 测试用例 2.5.3: 特殊网站类型测试
**测试目标：** 验证对特殊类型网站的支持和兼容性。

**SPA单页应用测试：**
```json
{
  "url": "https://app.example.com",
  "browser": "chrome"
}
```

**预期结果：**
- SPA应用正确加载
- 路由切换正常
- JavaScript框架正常工作

**验证点：**
- ✓ SPA路由正确处理
- ✓ 客户端路由正常
- ✓ 页面状态管理正确

---

**SSR服务端渲染网站测试：**
```json
{
  "url": "https://nextjs.example.com",
  "browser": "chrome"
}
```

**预期结果：**
- SSR内容正确渲染
- 客户端hydration正常
- 页面无闪烁或重渲染

**验证点：**
- ✓ SSR内容完整
- ✓ Hydration无错误
- ✓ 首屏渲染快速

---

**PWA渐进式Web应用测试：**
```json
{
  "url": "https://pwa.example.com",
  "browser": "chrome"
}
```

**预期结果：**
- PWA正确注册Service Worker
- 离线功能可用
- 安装提示正常显示

**验证点：**
- ✓ Service Worker注册成功
- ✓ 离线缓存正常
- ✓ PWA安装可用

---

**需要登录的网站测试：**
```json
{
  "url": "https://example.com/login",
  "browser": "chrome"
}
```

**预期结果：**
- 登录页面正确显示
- 表单可正常操作
- 登录后状态保持

**验证点：**
- ✓ 登录表单可操作
- ✓ Cookie正确保存
- ✓ 登录状态保持

---

**有复杂动画的网站测试：**
```json
{
  "url": "https://example.com/animations",
  "browser": "chrome"
}
```

**预期结果：**
- 动画流畅播放
- 性能正常，无卡顿
- 动画控制功能可用

**验证点：**
- ✓ CSS动画流畅
- ✓ JS动画正常
- ✓ 性能无问题

---

**使用WebSocket的网站测试：**
```json
{
  "url": "https://example.com/realtime",
  "browser": "chrome"
}
```

**预期结果：**
- WebSocket连接成功
- 实时数据传输正常
- 连接稳定性良好

**验证点：**
- ✓ WebSocket连接建立
- ✓ 实时消息传输
- ✓ 断线重连正常

---

**有大量JavaScript的网站测试：**
```json
{
  "url": "https://example.com/heavy-js",
  "browser": "chrome"
}
```

**预期结果：**
- JavaScript正确加载和执行
- 页面性能可接受
- 内存使用合理

**验证点：**
- ✓ JS执行无错误
- ✓ 加载时间合理
- ✓ 内存使用正常

**综合验证点：**
- ✓ 所有特殊类型网站都能正常工作
- ✓ 不同网站类型兼容性良好
- ✓ 性能表现符合预期
- ✓ 无功能性障碍

---