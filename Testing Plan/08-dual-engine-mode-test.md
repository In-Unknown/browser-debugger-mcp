## 五、双引擎模式测试

### 5.1 Chrome引擎测试

#### 测试用例 5.1.1: Chrome基本页面打开
**调用：**
```json
{
  "url": "https://example.com",
  "browser": "chrome"
}
```

**预期结果：**
- 页面成功打开
- 使用Chrome浏览器
- Chrome进程启动

**验证点：**
- ✓ Chrome浏览器正确启动
- ✓ 页面正常加载

---

#### 测试用例 5.1.2: Chrome多个页面
**顺序调用：**
1. `open_page` → `https://example.com` with `browser: "chrome"`
2. `open_page` → `https://example.org` with `browser: "chrome"`
3. `open_page` → `https://example.net` with `browser: "chrome"`

**预期结果：**
- 所有页面成功打开
- 使用同一个Chrome浏览器实例
- `list_pages` 显示3个页面

**验证点：**
- ✓ Chrome支持多页面
- ✓ 浏览器实例正确共享

---

#### 测试用例 5.1.3: Chrome脚本执行
**前置步骤：** 用Chrome打开页面

**调用：**
```json
{
  "pageId": "<chromePageId>",
  "script": "navigator.userAgent"
}
```

**预期结果：**
- 返回Chrome的User-Agent字符串

**验证点：**
- ✓ Chrome环境正确
- ✓ JavaScript正常执行

---

#### 测试用例 5.1.4: Chrome控制台环境
**前置步骤：** 用Chrome打开页面

**调用：**
```json
{
  "pageId": "<chromePageId>",
  "code": "let x = 'chrome'; x"
}
```

**预期结果：**
- `success: true`
- `result: "chrome"`

**验证点：**
- ✓ Chrome控制台环境正常
- ✓ 变量持久化

---

### 5.2 Edge引擎测试

#### 测试用例 5.2.1: Edge基本页面打开
**调用：**
```json
{
  "url": "https://example.com",
  "browser": "edge"
}
```

**预期结果：**
- 页面成功打开
- 使用Edge浏览器
- Edge进程启动

**验证点：**
- ✓ Edge浏览器正确启动
- ✓ 页面正常加载

---

#### 测试用例 5.2.2: Edge持久化模式
**步骤：**
1. 用Edge打开页面A（如 https://github.com）
2. 关闭页面A
3. 再次用Edge打开页面A

**预期结果：**
- 第2步关闭页面时，Edge浏览器保持运行
- 第3步打开页面时，重用现有Edge浏览器实例

**验证点：**
- ✓ Edge持久化模式正常
- ✓ 浏览器实例保持运行

---

#### 测试用例 5.2.3: Edge插件清理
**步骤：**
1. 用Edge打开包含插件的页面
2. 检查Edge的扩展是否被禁用
3. 关闭所有Edge页面

**预期结果：**
- 插件/扩展被禁用
- Edge浏览器保持运行

**验证点：**
- ✓ 插件清理机制工作
- ✓ 持久化模式不受影响

---

#### 测试用例 5.2.4: Edge脚本执行
**前置步骤：** 用Edge打开页面

**调用：**
```json
{
  "pageId": "<edgePageId>",
  "script": "navigator.userAgent"
}
```

**预期结果：**
- 返回Edge的User-Agent字符串

**验证点：**
- ✓ Edge环境正确
- ✓ JavaScript正常执行

---

#### 测试用例 5.2.5: Edge控制台环境
**前置步骤：** 用Edge打开页面

**调用：**
```json
{
  "pageId": "<edgePageId>",
  "code": "let x = 'edge'; x"
}
```

**预期结果：**
- `success: true`
- `result: "edge"`

**验证点：**
- ✓ Edge控制台环境正常
- ✓ 变量持久化

---

#### 测试用例 5.2.6: 沉浸式翻译插件 onboarding 自动关闭
**测试目标：** 验证系统能够自动关闭沉浸式翻译插件弹出的 onboarding 引导页。

**前置条件：**
- Edge 浏览器已安装沉浸式翻译（Immersive Translate）插件
- 插件配置为在访问新页面时弹出 onboarding

**步骤：**
1. 调用 `open_page` → `{"url": "https://example.com", "browser": "edge"}`
2. 等待 2 秒（等待自动关闭逻辑执行）
3. 调用 `list_pages` 检查页面列表

**预期结果：**
- 主页面（https://example.com）仍然打开
- 沉浸式翻译的 onboarding 页面被自动关闭
- list_pages 返回的页面数量为 1（主页面）

**验证点：**
- ✓ 沉浸式翻译 onboarding 页面被正确识别
- ✓ onboarding 页面在 2 秒后被自动关闭
- ✓ 主页面不受影响

---

#### 测试用例 5.2.7: Edge 浏览器 onboarding 页面自动关闭
**测试目标：** 验证系统能够自动关闭 Edge 浏览器自身的 onboarding 或 welcome 页面。

**步骤：**
1. 调用 `open_page` → `{"url": "https://example.com", "browser": "edge"}`
2. 观察是否有 Edge 自身的 onboarding 或 welcome 页面弹出
3. 等待 500ms（等待自动关闭逻辑执行）
4. 调用 `list_pages` 检查页面列表

**预期结果：**
- 主页面（https://example.com）仍然打开
- Edge 的 onboarding/welcome 页面被自动关闭
- list_pages 返回的页面数量为 1（主页面）

**验证点：**
- ✓ Edge onboarding/welcome 页面被正确识别
- ✓ onboarding/welcome 页面在 500ms 后被自动关闭
- ✓ 主页面不受影响

---

#### 测试用例 5.2.8: 非插件页面不受影响
**测试目标：** 验证自动关闭逻辑只针对特定的 onboarding/welcome 页面，不影响正常页面。

**步骤：**
1. 调用 `open_page` → `{"url": "https://example.com", "browser": "edge"}`
2. 调用 `open_page` → `{"url": "https://example.org", "browser": "edge"}`
3. 调用 `open_page` → `{"url": "https://example.net", "browser": "edge"}`
4. 等待 2 秒
5. 调用 `list_pages` 检查页面列表

**预期结果：**
- 三个正常页面都仍然打开
- list_pages 返回的页面数量为 3
- 没有正常页面被误关闭

**验证点：**
- ✓ 正常页面不受自动关闭逻辑影响
- ✓ 只关闭特定 onboarding/welcome 页面
- ✓ 页面列表正确

---

#### 测试用例 5.2.9: Edge浏览器初始化失败 - Edge未安装（新增）
**测试目标：** 验证当Edge浏览器未安装时，系统提供详细的错误信息和解决方案。

**前置条件：**
- 系统未安装Microsoft Edge浏览器
- 或修改browser-config.json中的edgePath指向不存在的路径

**调用：**
```json
{
  "url": "https://example.com",
  "browser": "edge"
}
```

**预期结果：**
- `open_page` 返回失败
- 错误信息包含："Failed to initialize Edge browser"
- 控制台输出详细的错误诊断信息，包括：
  - "Edge Browser Initialization Failed" 分隔线
  - "Possible causes:" 部分，列出可能原因
  - "Solutions:" 部分，提供解决方案
- 具体错误信息提及：Edge未安装或edgePath配置错误

**验证点：**
- ✓ 错误信息清晰明确
- ✓ 提供详细的诊断信息
- ✓ 列出可能原因：
  * Microsoft Edge未安装
  * Edge executable path配置错误
  * Edge依赖项缺失
- ✓ 提供解决方案：
  * 安装Microsoft Edge
  * 检查edgePath配置
  * 移除edgePath使用默认系统Edge

**补充说明：** 此功能在 [PageManager.ts#L217](../src/PageManager.ts#L217) 实现，帮助用户快速诊断和解决Edge初始化问题。

---

#### 测试用例 5.2.10: Edge浏览器初始化失败 - UserData目录错误（新增）
**测试目标：** 验证当Edge用户数据目录不可访问时，系统提供详细的错误信息和解决方案。

**前置条件：**
- browser-config.json中的userDataDir指向不存在的目录
- 或目录权限不足
- 或另一个Edge实例正在使用该profile

**调用：**
```json
{
  "url": "https://example.com",
  "browser": "edge"
}
```

**预期结果：**
- `open_page` 返回失败
- 错误信息包含："Failed to initialize Edge browser"
- 控制台输出详细的错误诊断信息，包括：
  - "Edge User Data Directory Error" 分隔线
  - "Possible causes:" 部分
  - "Solutions:" 部分
- 具体错误信息提及userDataDir相关问题

**验证点：**
- ✓ 错误信息清晰明确
- ✓ 提供详细的诊断信息
- ✓ 列出可能原因：
  * 用户数据目录不可访问
  * 目录权限不足
  * 另一个Edge实例正在使用该profile
- ✓ 提供解决方案：
  * 关闭所有运行的Edge浏览器实例
  * 检查userDataDir路径是否正确
  * 确保应用有写入权限
  * 尝试使用不同的userDataDir路径

**补充说明：** 此功能在 [PageManager.ts#L241](../src/PageManager.ts#L241) 实现，帮助用户快速诊断和解决userDataDir相关问题。

---

#### 测试用例 5.2.11: UserData目录自动创建（新增）
**测试目标：** 验证当userDataDir不存在时，系统能够自动创建目录。

**前置条件：**
- browser-config.json中的userDataDir指向一个不存在的目录路径
- 父目录存在且有写入权限

**调用：**
```json
{
  "url": "https://example.com",
  "browser": "edge"
}
```

**预期结果：**
- Edge浏览器成功初始化
- 页面成功打开
- userDataDir目录被自动创建
- 控制台输出："User data directory created successfully"

**验证点：**
- ✓ 不存在的userDataDir被自动创建
- ✓ 目录创建成功
- ✓ Edge浏览器正常启动
- ✓ 不影响页面打开功能

**补充说明：** 此功能在 [PageManager.ts#L210](../src/PageManager.ts#L210) 实现，提升用户体验，减少配置错误。

---

### 5.3 持久化功能全面测试（强制执行）
**测试目标：** 验证Edge浏览器的持久化功能，确保数据能够正确保持和恢复。

#### 测试用例 5.3.1: Cookie持久化测试
**步骤：**
1. 使用Edge浏览器打开需要登录的网站（如GitHub）
2. 执行登录操作
3. 关闭所有Edge页面
4. 等待5-10秒
5. 再次使用Edge浏览器打开同一网站

**验证Cookie保持：**
```json
{
  "pageId": "<pageId>",
  "script": "document.cookie"
}
```

**预期结果：**
- 第2步：登录成功，Cookie被保存
- 第3步：Edge浏览器保持运行
- 第5步：网站显示已登录状态
- Cookie保持完整，无需重新登录

**验证点：**
- ✓ Cookie正确保存
- ✓ Cookie正确恢复
- ✓ 登录状态保持
- ✓ 持久化机制正常

---

#### 测试用例 5.3.2: localStorage持久化测试
**步骤：**
1. 使用Edge浏览器打开测试页面
2. 执行设置localStorage操作：
```json
{
  "pageId": "<pageId>",
  "script": "localStorage.setItem('testKey', 'testValue')"
}
```

3. 验证localStorage已设置：
```json
{
  "pageId": "<pageId>",
  "script": "localStorage.getItem('testKey')"
}
```

4. 关闭所有Edge页面
5. 等待5-10秒
6. 再次使用Edge浏览器打开同一页面
7. 验证localStorage是否保持：
```json
{
  "pageId": "<pageId>",
  "script": "localStorage.getItem('testKey')"
}
```

**预期结果：**
- 步骤3: 返回 "testValue"
- 步骤7: 返回 "testValue"，数据保持完整

**验证点：**
- ✓ localStorage正确保存
- ✓ localStorage正确恢复
- ✓ 数据完整性保持
- ✓ 持久化机制正常

---

#### 测试用例 5.3.3: sessionStorage持久化测试
**步骤：**
1. 使用Edge浏览器打开测试页面
2. 执行设置sessionStorage操作：
```json
{
  "pageId": "<pageId>",
  "script": "sessionStorage.setItem('testKey', 'testValue')"
}
```

3. 验证sessionStorage已设置：
```json
{
  "pageId": "<pageId>",
  "script": "sessionStorage.getItem('testKey')"
}
```

4. 关闭所有Edge页面
5. 等待5-10秒
6. 再次使用Edge浏览器打开同一页面
7. 验证sessionStorage是否保持：
```json
{
  "pageId": "<pageId>",
  "script": "sessionStorage.getItem('testKey')"
}
```

**预期结果：**
- 步骤3: 返回 "testValue"
- 步骤7: 返回 null（sessionStorage在关闭页面后应被清除）

**验证点：**
- ✓ sessionStorage正确保存
- ✓ sessionStorage正确清除
- ✓ 生命周期管理正确
- ✓ 与localStorage区别明确

---

#### 测试用例 5.3.4: 网站设置持久化测试
**步骤：**
1. 使用Edge浏览器打开B站（bilibili.com）
2. 修改网站设置（如播放器音量、画质等）
3. 关闭所有Edge页面
4. 等待5-10秒
5. 再次使用Edge浏览器打开B站
6. 检查设置是否保持

**预期结果：**
- 步骤2：设置成功保存
- 步骤6：设置保持完整，无需重新设置

**验证点：**
- ✓ 网站设置正确保存
- ✓ 网站设置正确恢复
- ✓ 用户体验保持一致
- ✓ 持久化机制正常

---

#### 测试用例 5.3.5: 浏览器历史记录持久化测试
**步骤：**
1. 使用Edge浏览器打开多个页面：
   - https://www.baidu.com
   - https://www.zhihu.com
   - https://www.bilibili.com
2. 在最后一个页面检查历史记录：
```json
{
  "pageId": "<pageId>",
  "script": "history.length"
}
```

3. 关闭所有Edge页面
4. 等待5-10秒
5. 再次使用Edge浏览器打开任意网站
6. 检查历史记录：
```json
{
  "pageId": "<pageId>",
  "script": "history.length"
}
```

**预期结果：**
- 步骤2：返回大于1的值（包含历史记录）
- 步骤6：历史记录保持

**验证点：**
- ✓ 浏览器历史正确保存
- ✓ 浏览器历史正确恢复
- ✓ 导航功能正常
- ✓ 持久化机制正常

---

#### 测试用例 5.3.6: 扩展插件持久化测试
**步骤：**
1. 确认Edge浏览器已加载扩展插件（如VPN、翻译等）
2. 使用Edge浏览器打开需要扩展的网站（如GitHub）
3. 验证扩展是否正常工作：
```json
{
  "pageId": "<pageId>",
  "script": "document.querySelector('.extension-indicator') !== null"
}
```

4. 关闭所有Edge页面
5. 等待5-10秒
6. 再次使用Edge浏览器打开同一网站
7. 验证扩展是否仍然工作

**预期结果：**
- 步骤3：扩展正常工作
- 步骤7：扩展仍然正常工作

**验证点：**
- ✓ 扩展插件正确加载
- ✓ 扩展插件正确保持
- ✓ 扩展功能正常
- ✓ 持久化机制正常

---

#### 测试用例 5.3.7: 持久化跨网站测试
**步骤：**
1. 使用Edge浏览器打开网站A（如GitHub）
2. 在网站A执行登录操作
3. 关闭网站A的页面
4. 使用Edge浏览器打开网站B（如其他需要登录的网站）
5. 关闭网站B的页面
6. 再次使用Edge浏览器打开网站A
7. 验证网站A的登录状态

**预期结果：**
- 步骤7：网站A显示已登录状态

**验证点：**
- ✓ 跨网站持久化正常
- ✓ 数据隔离正确
- ✓ 登录状态保持
- ✓ 持久化机制正常

---

#### 测试用例 5.3.8: 持久化性能测试
**步骤：**
1. 使用Edge浏览器打开网站A
2. 执行大量数据操作：
```json
{
  "pageId": "<pageId>",
  "script": "for(let i=0; i<1000; i++) { localStorage.setItem('key'+i, 'value'+i); }"
}
```

3. 关闭页面
4. 立即重新打开页面
5. 验证数据完整性：
```json
{
  "pageId": "<pageId>",
  "script": "localStorage.getItem('key999')"
}
```

6. 测试恢复时间

**预期结果：**
- 步骤5：返回 "value999"
- 恢复时间在可接受范围内（< 2秒）

**验证点：**
- ✓ 大量数据持久化正常
- ✓ 数据完整性保持
- ✓ 恢复性能良好
- ✓ 持久化机制高效

---

#### 测试用例 5.3.9: 持久化异常恢复测试
**步骤：**
1. 使用Edge浏览器打开网站
2. 执行数据操作：
```json
{
  "pageId": "<pageId>",
  "script": "localStorage.setItem('test', 'data')"
}
```

3. 在数据操作过程中强制关闭Edge浏览器（模拟异常）
4. 等待5秒
5. 重新使用Edge浏览器打开同一网站
6. 验证数据是否恢复

**预期结果：**
- 步骤6：数据要么完整恢复，要么被正确处理（不出现损坏数据）

**验证点：**
- ✓ 异常情况处理正确
- ✓ 数据一致性保持
- ✓ 损坏数据清理机制
- ✓ 持久化机制健壮

---

#### 测试用例 5.3.10: 持久化安全隔离测试
**步骤：**
1. 使用Edge浏览器打开网站A
2. 在网站A设置敏感数据：
```json
{
  "pageId": "<pageId>",
  "script": "localStorage.setItem('sensitive', 'secret')"
}
```

3. 关闭网站A
4. 使用Edge浏览器打开网站B（不同域名）
5. 尝试在网站B访问网站A的数据：
```json
{
  "pageId": "<pageId>",
  "script": "localStorage.getItem('sensitive')"
}
```

**预期结果：**
- 步骤5：返回 null（无法访问其他域的数据）

**验证点：**
- ✓ 域隔离正确
- ✓ 安全机制正常
- ✓ 数据不会泄露
- ✓ 符合浏览器安全规范

**综合验证点：**
- ✓ 所有持久化功能都能正常工作
- ✓ 数据保存和恢复准确
- ✓ 性能表现良好
- ✓ 安全隔离正确
- ✓ 异常处理健壮
- ✓ 无数据丢失或损坏

---

### 5.4 双引擎共存测试

#### 测试用例 5.3.1: 同时使用Chrome和Edge
**顺序调用：**
1. `open_page` → `https://example.com` with `browser: "chrome"`
2. `open_page` → `https://example.org` with `browser: "edge"`

**然后调用：** `list_pages`

**预期结果：**
- `total: 2`
- 一个Chrome页面，一个Edge页面
- 两个浏览器进程同时运行

**验证点：**
- ✓ 双引擎可以共存
- ✓ 页面正确分配到对应引擎

---

#### 测试用例 5.3.2: Chrome和Edge独立控制台环境
**顺序调用：**
1. 用Chrome打开页面A
2. 用Edge打开页面B
3. 在页面A执行 `console_execute` → `"let x = 'chrome'; x"`
4. 在页面B执行 `console_execute` → `"let x = 'edge'; x"`
5. 在页面A执行 `console_execute` → `"x"`
6. 在页面B执行 `console_execute` → `"x"`

**预期结果：**
- 步骤3: 返回 "chrome"
- 步骤4: 返回 "edge"
- 步骤5: 返回 "chrome"
- 步骤6: 返回 "edge"

**验证点：**
- ✓ 两个引擎的控制台环境独立
- ✓ 变量不互相干扰

---

#### 测试用例 5.3.3: 关闭一个引擎不影响另一个
**顺序调用：**
1. 用Chrome打开页面A
2. 用Edge打开页面B
3. 关闭Chrome页面A
4. 检查Edge页面B是否仍然存在

**调用：** `list_pages`

**预期结果：**
- Edge页面B仍然存在
- Chrome进程可能被关闭（如果这是最后一个Chrome页面）

**验证点：**
- ✓ 一个引擎关闭不影响另一个
- ✓ 独立生命周期管理

---

#### 测试用例 5.3.4: 双引擎错误隔离
**步骤：**
1. 用Chrome打开页面A
2. 用Edge打开页面B
3. 在页面A执行错误的JavaScript代码
4. 在页面B执行正常的JavaScript代码

**预期结果：**
- 步骤3: Chrome页面报错，但不影响Edge页面
- 步骤4: Edge页面正常执行

**验证点：**
- ✓ 错误隔离正确
- ✓ 一个引擎的故障不影响另一个

---