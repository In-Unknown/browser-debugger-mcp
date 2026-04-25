## 三、JavaScript执行测试

### 3.1 console_execute 测试

#### 测试用例 3.1.1: 创建控制台环境并执行代码
**前置步骤：** 打开一个页面

**调用：**
```json
{
  "pageId": "<pageId>",
  "code": "let x = 10; x * 2",
  "resetContext": false
}
```

**预期结果：**
- `success: true`
- `result: 20`
- `executionTime` 大于 0
- 如果成功，可能包含 `preview` 字段

**验证点：**
- ✓ 控制台环境自动创建
- ✓ 代码执行成功
- ✓ 变量持久化

---

#### 测试用例 3.1.2: 变量持久化测试
**顺序调用：**
1. `console_execute` → `"let counter = 0;"`
2. `console_execute` → `"counter += 1; counter"`
3. `console_execute` → `"counter += 5; counter"`

**预期结果：**
- 第一次: `result: 0`
- 第二次: `result: 1`
- 第三次: `result: 6`

**验证点：**
- ✓ 变量在控制台环境中持久化
- ✓ 状态保持

---

#### 测试用例 3.1.3: 使用top-level await
**调用：**
```json
{
  "pageId": "<pageId>",
  "code": "await new Promise(r => setTimeout(r, 100)); 'done'"
}
```

**预期结果：**
- `success: true`
- `result: "done"`
- `executionTime` 大约 100ms+

**验证点：**
- ✓ top-level await 支持
- ✓ 异步操作正常

---

#### 测试用例 3.1.4: 重置控制台环境
**顺序调用：**
1. `console_execute` → `"let temp = 'test';"`
2. `console_execute` → `"temp"` （应返回 "test"）
3. `console_execute` → `"temp"` with `resetContext: true` （应失败）
4. `console_execute` → `"temp"` （应失败）

**预期结果：**
- 步骤2: 返回 "test"
- 步骤3: 返回错误或undefined（temp已不存在）
- 步骤4: 返回错误或undefined

**验证点：**
- ✓ resetContext 清除环境
- ✓ 变量被正确重置

---

#### 测试用例 3.1.5: 错误代码执行
**调用：**
```json
{
  "pageId": "<pageId>",
  "code": "throw new Error('console error')"
}
```

**预期结果：**
- `success: false`
- `error` 包含 "console error"
- 错误被记录在历史中

**验证点：**
- ✓ 错误正确处理
- ✓ 错误不影响环境

---

#### 测试用例 3.1.6: 重复resetContext测试
**顺序调用：**
1. `console_execute` → `"let x = 1;"`
2. `console_execute` → `"x"` with `resetContext: true`
3. `console_execute` → `"x"` with `resetContext: true` （再次重置）

**预期结果：**
- 步骤1: 返回 1
- 步骤2: x 不存在，返回错误或undefined
- 步骤3: 环境已是空状态，行为一致

**验证点：**
- ✓ 重复reset不会导致错误
- ✓ reset操作幂等

---

#### 测试用例 3.1.7: CDP会话创建失败处理
**步骤：**
1. 创建一个页面
2. 手动关闭页面（通过浏览器或close_page）
3. 尝试在该已关闭的页面上执行console_execute

**调用：**
```json
{
  "pageId": "<closedPageId>",
  "code": "console.log('test')"
}
```

**预期结果：**
- `success: false`
- `error` 包含 "Failed to init console CDP session" 或 "Page with id ... not found"

**验证点：**
- ✓ CDP会话创建失败时错误处理正确
- ✓ 错误信息清晰明确

---

#### 测试用例 3.1.8: 特殊对象类型处理 - Map
**测试目标：** 验证console_execute能正确处理Map对象，返回结构化数据。

**调用：**
```json
{
  "pageId": "<pageId>",
  "code": "new Map([['key1', 'value1'], ['key2', 'value2'], ['key3', 'value3']])"
}
```

**预期结果：**
- `success: true`
- `result` 包含结构化Map数据：
  ```json
  {
    "__type": "Map",
    "size": 3,
    "entries": [
      ["key1", "value1"],
      ["key2", "value2"],
      ["key3", "value3"]
    ]
  }
  ```
- 如果Map有超过10个条目，只返回前10个

**验证点：**
- ✓ Map对象被正确识别
- ✓ 返回数据包含__type、size、entries字段
- ✓ entries是键值对数组
- ✓ 大Map（>10条目）只返回前10个条目

---

#### 测试用例 3.1.9: 特殊对象类型处理 - Set
**测试目标：** 验证console_execute能正确处理Set对象，返回结构化数据。

**调用：**
```json
{
  "pageId": "<pageId>",
  "code": "new Set([1, 2, 3, 4, 5])"
}
```

**预期结果：**
- `success: true`
- `result` 包含结构化Set数据：
  ```json
  {
    "__type": "Set",
    "size": 5,
    "entries": [1, 2, 3, 4, 5]
  }
  ```
- 如果Set有超过10个元素，只返回前10个

**验证点：**
- ✓ Set对象被正确识别
- ✓ 返回数据包含__type、size、entries字段
- ✓ entries是值数组
- ✓ 大Set（>10元素）只返回前10个元素

---

#### 测试用例 3.1.10: 特殊对象类型处理 - Date
**测试目标：** 验证console_execute能正确处理Date对象，返回结构化数据。

**调用：**
```json
{
  "pageId": "<pageId>",
  "code": "new Date('2026-04-06T12:00:00Z')"
}
```

**预期结果：**
- `success: true`
- `result` 包含结构化Date数据：
  ```json
  {
    "__type": "Date",
    "isoString": "2026-04-06T12:00:00.000Z",
    "timestamp": 1743902400000
  }
  ```

**验证点：**
- ✓ Date对象被正确识别
- ✓ 返回数据包含__type、isoString、timestamp字段
- ✓ isoString是ISO 8601格式
- ✓ timestamp是Unix时间戳（毫秒）

---

#### 测试用例 3.1.11: 特殊对象类型处理 - RegExp
**测试目标：** 验证console_execute能正确处理RegExp对象，返回结构化数据。

**调用：**
```json
{
  "pageId": "<pageId>",
  "code": "/test.*pattern/gi"
}
```

**预期结果：**
- `success: true`
- `result` 包含结构化RegExp数据：
  ```json
  {
    "__type": "RegExp",
    "source": "test.*pattern",
    "flags": "gi"
  }
  ```

**验证点：**
- ✓ RegExp对象被正确识别
- ✓ 返回数据包含__type、source、flags字段
- ✓ source包含正则表达式模式
- ✓ flags包含修饰符（g、i、m等）

---

#### 测试用例 3.1.12: 特殊对象类型处理 - Error
**测试目标：** 验证console_execute能正确处理Error对象，返回结构化数据。

**调用：**
```json
{
  "pageId": "<pageId>",
  "code": "new Error('Test error message')"
}
```

**预期结果：**
- `success: true`
- `result` 包含结构化Error数据：
  ```json
  {
    "__type": "Error",
    "name": "Error",
    "message": "Test error message"
  }
  ```

**验证点：**
- ✓ Error对象被正确识别
- ✓ 返回数据包含__type、name、message字段
- ✓ name包含错误类型（Error、TypeError等）
- ✓ message包含错误消息

---

#### 测试用例 3.1.13: 大型对象性能限制测试
**测试目标：** 验证console_execute正确应用性能限制常量（MAX_OBJECT_PROPERTIES、MAX_ARRAY_LENGTH、MAX_STRING_LENGTH）。

**步骤1：大型对象属性限制测试**
```json
{
  "pageId": "<pageId>",
  "code": "const obj = {}; for (let i = 0; i < 2000; i++) obj[`prop${i}`] = i; obj"
}
```

**预期结果：**
- `success: true`
- `result` 只包含前1000个属性
- 不会抛出错误或崩溃

**验证点：**
- ✓ MAX_OBJECT_PROPERTIES=1000限制生效
- ✓ 大型对象被正确截断
- ✓ 性能稳定

**步骤2：大型数组长度限制测试**
```json
{
  "pageId": "<pageId>",
  "code": "Array.from({length: 200}, (_, i) => i)"
}
```

**预期结果：**
- `success: true`
- `result` 只包含前100个元素
- 不会抛出错误或崩溃

**验证点：**
- ✓ MAX_ARRAY_LENGTH=100限制生效
- ✓ 大型数组被正确截断
- ✓ 性能稳定

**步骤3：长字符串长度限制测试**
```json
{
  "pageId": "<pageId>",
  "code": "'a'.repeat(20000)"
}
```

**预期结果：**
- `success: true`
- `result` 只包含前10000个字符
- 不会抛出错误或崩溃

**验证点：**
- ✓ MAX_STRING_LENGTH=10000限制生效
- ✓ 长字符串被正确截断
- ✓ 性能稳定

**补充说明：** 性能限制常量定义在 [PageManager.ts#L58](../src/PageManager.ts#L58)，用于防止大型对象序列化导致的性能问题和内存溢出。

---

#### 测试用例 3.1.14: ensureExecutionContextReady集成测试
**测试目标：** 验证console_execute在执行前正确调用ensureExecutionContextReady确保执行上下文已就绪。

**步骤：**
1. 打开一个新页面
2. 在页面加载完成前立即执行console_execute代码
3. 观察执行结果

**调用：**
```json
{
  "pageId": "<pageId>",
  "code": "document.readyState"
}
```

**预期结果：**
- `success: true`
- 如果执行上下文未就绪，返回明确的错误信息："Execution context not ready: ..."
- 不会导致页面崩溃或无响应

**验证点：**
- ✓ ensureExecutionContextReady被正确调用
- ✓ 执行上下文未就绪时返回明确错误
- ✓ 错误信息包含具体原因
- ✓ 不会导致系统不稳定

**补充说明：** 此功能在 [PageManager.ts#L1120](../src/PageManager.ts#L1120) 实现，用于确保在执行JavaScript代码前页面执行上下文已准备好。

---

### 3.2 get_console_history 测试

#### 测试用例 3.2.1: 获取完整历史
**前置步骤：** 执行多个 `console_execute` 调用

**调用：**
```json
{
  "pageId": "<pageId>"
}
```

**预期结果：**
- `success: true`
- `history` 数组包含所有执行记录
- 每条记录包含：`code`、`result`、`preview`、`timestamp`、`executionTime`、`success`、`error`

**验证点：**
- ✓ 历史记录完整
- ✓ 每条记录信息完整

---

#### 测试用例 3.2.2: 历史记录顺序
**前置步骤：** 按顺序执行多次代码

**调用：** `get_console_history`

**预期结果：**
- `history` 数组按执行时间排序
- 时间戳递增

**验证点：**
- ✓ 时间顺序正确

---

#### 测试用例 3.2.3: 获取不存在页面的历史（错误处理）
**调用：**
```json
{
  "pageId": "non-existent-page"
}
```

**预期结果：**
- `success: false`
- 包含错误信息

**验证点：**
- ✓ 错误处理正确

---

### 3.3 预览生成测试

#### 测试用例 3.3.1: 综合预览测试（基本类型·数组·对象·函数·字符串·DOM·嵌套·特殊类型·循环引用）
**前置步骤：** 打开页面

**步骤1：基本类型预览**
```json
{
  "pageId": "<pageId>",
  "code": "null"
}
```

**预期结果：**
- `success: true`
- `result: null`
- 包含 `preview` 字段

**步骤2：数组预览**
```json
{
  "pageId": "<pageId>",
  "code": "[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]"
}
```

**预期结果：**
- `success: true`
- `result` 为完整数组
- `preview` 字段显示数组摘要

**步骤3：对象预览**
```json
{
  "pageId": "<pageId>",
  "code": "({ a: 1, b: 2, c: { d: 3 } })"
}
```

**预期结果：**
- `success: true`
- `result` 为完整对象
- `preview` 显示对象结构

**步骤4：函数预览**
```json
{
  "pageId": "<pageId>",
  "code": "() => { return 'test'; }"
}
```

**预期结果：**
- `success: true`
- `result` 为函数定义
- `preview` 显示函数签名

**步骤5：字符串截断预览**
```json
{
  "pageId": "<pageId>",
  "code": "'a'.repeat(1000)"
}
```

**预期结果：**
- `success: true`
- `result` 为完整字符串
- `preview` 显示截断后的字符串（800字符限制）

**步骤6：DOM元素预览**
```json
{
  "pageId": "<pageId>",
  "code": "document.body"
}
```

**预期结果：**
- `success: true`
- `result` 为DOM元素
- `preview` 显示元素标签和属性

**步骤7：复杂嵌套结构预览**
```json
{
  "pageId": "<pageId>",
  "code": "({ a: { b: { c: { d: { e: 'deep' } } } } })"
}
```

**预期结果：**
- `success: true`
- `result` 为完整嵌套对象
- `preview` 显示多层嵌套结构

**步骤8：HTML预览截断测试**
```json
{
  "pageId": "<pageId>",
  "code": "document.documentElement.outerHTML"
}
```

**预期结果：**
- `success: true`
- `result` 为完整HTML
- `preview` 显示截断后的HTML（800字符限制）

**步骤9：Symbol和undefined预览**
```json
{
  "pageId": "<pageId>",
  "code": "Symbol('test')"
}
```

**预期结果：**
- `success: true`
- `result` 为Symbol
- `preview` 显示Symbol描述

**步骤10：循环引用预览**
```json
{
  "pageId": "<pageId>",
  "code": "let obj = {}; obj.self = obj; obj"
}
```

**预期结果：**
- `success: true`
- `result` 为对象
- `preview` 显示循环引用信息

**综合验证点：**
- ✓ 基本类型正确返回，预览信息生成
- ✓ 数组正确返回，预览简洁
- ✓ 对象正确返回，嵌套结构预览
- ✓ 函数正确返回，函数签名预览
- ✓ 长字符串完整返回，预览正确截断（800字符限制）
- ✓ DOM元素正确返回，元素信息预览
- ✓ 深度嵌套完整返回，预览显示层级
- ✓ 完整HTML返回，预览正确截断
- ✓ Symbol正确处理，特殊类型预览
- ✓ 循环引用正确处理
- ✓ 预览显示引用

---

#### 测试用例 3.3.2: 大型数组预览
**调用：**
```json
{
  "pageId": "<pageId>",
  "code": "Array.from({ length: 1000 }, (_, i) => i)"
}
```

**预期结果：**
- `success: true`
- `result` 为完整数组
- `preview` 显示数组摘要和长度

**验证点：**
- ✓ 大型数组完整返回
- ✓ 预览简洁高效

---

#### 测试用例 3.3.3: Map和Set预览
**调用：**
```json
{
  "pageId": "<pageId>",
  "code": "new Map([['a', 1], ['b', 2]])"
}
```

**预期结果：**
- `success: true`
- `result` 为Map对象
- `preview` 显示Map条目

**验证点：**
- ✓ Map正确返回
- ✓ 预览显示条目

---

#### 测试用例 3.3.4: Date和RegExp预览
**调用：**
```json
{
  "pageId": "<pageId>",
  "code": "new Date('2024-01-01')"
}
```

**预期结果：**
- `success: true`
- `result` 为Date对象
- `preview` 显示日期字符串

**验证点：**
- ✓ Date正确返回
- ✓ 日期格式预览

---