## 四、页面检查与操作测试

### 4.1 inspect_element 测试

#### 测试用例 4.1.1: 检查单个元素
**前置步骤：** 打开一个包含元素的页面

**调用：**
```json
{
  "pageId": "<pageId>",
  "selector": "body"
}
```

**预期结果：**
- `success: true`
- 包含 `htmlPreview`、`boundingBox`、`computedStyles` 字段
- `boundingBox` 包含 `x`、`y`、`width`、`height`

**验证点：**
- ✓ 元素正确选择
- ✓ HTML内容正确
- ✓ 边界框准确
- ✓ 样式信息完整

---

#### 测试用例 4.1.2: 检查不存在的元素（错误处理）
**调用：**
```json
{
  "pageId": "<pageId>",
  "selector": ".non-existent-class"
}
```

**预期结果：**
- `success: false`
- 包含错误信息
- 错误信息说明元素未找到

**验证点：**
- ✓ 错误处理正确
- ✓ 错误信息清晰

---

#### 测试用例 4.1.3: 指定要获取的样式
**调用：**
```json
{
  "pageId": "<pageId>",
  "selector": "body",
  "stylesToGet": ["display", "margin", "padding"]
}
```

**预期结果：**
- `success: true`
- `computedStyles` 只包含指定的属性

**验证点：**
- ✓ 指定样式正确返回
- ✓ 未指定样式不返回

---

#### 测试用例 4.1.4: Markdown格式输出（新增功能）
**测试目标：** 验证inspectElement工具支持markdown格式输出，并自动注入data-ai-id属性。

**前置步骤：** 打开一个包含复杂HTML结构的页面

**调用：**
```json
{
  "pageId": "<pageId>",
  "selector": "body",
  "format": "markdown"
}
```

**预期结果：**
- `success: true`
- 返回格式化的markdown内容
- 所有可见元素都被包含在markdown中
- 不可见元素（width=0、height=0、display:none、visibility:hidden、opacity:0）被过滤
- 每个元素包含元素类型、属性、文本内容和边框信息
- 自动生成并注入唯一的`data-ai-id`属性
- 生成`page_structure.md`文件保存完整的页面结构

**验证点：**
- ✓ markdown格式正确生成
- ✓ 不可见元素被过滤（不应在结果中出现）
- ✓ 交互元素（button、input、select、textarea、a）只要可见就保留
- ✓ 结构元素（div、section等）必须包含文本或事件监听器才保留
- ✓ data-ai-id属性正确注入且唯一
- ✓ page_structure.md文件成功创建
- ✓ 元素可见性检查使用getBoundingClientRect()返回width>0 && height>0
- ✓ CSS属性检查：display !== 'none' && visibility !== 'hidden' && opacity !== '0'

**补充说明：** 此功能使用turndown库进行HTML到Markdown转换，支持结构化输出，便于AI理解和处理页面结构。

---

#### 测试用例 4.1.5: Markdown格式与JSON格式对比
**测试目标：** 验证format参数支持'json'和'markdown'两种格式，默认为'json'。

**步骤：**
1. 调用 `inspect_element` → `selector: "body", format: "json"`（或省略format参数）
2. 调用 `inspect_element` → `selector: "body", format: "markdown"`

**预期结果：**
- 第一次调用：返回JSON格式数据，包含htmlPreview、boundingBox、computedStyles等字段
- 第二次调用：返回markdown格式文本，不包含上述JSON字段
- 两次调用的元素可见性过滤规则一致

**验证点：**
- ✓ format参数正确控制输出格式
- ✓ 默认格式为'json'
- ✓ 两种格式的可见性过滤规则相同
- ✓ 不可见元素在两种格式下都被过滤

---

### 4.2 simulate_action 测试

#### 测试用例 4.2.1: 基础元素操作
**前置步骤：** 打开包含交互元素的页面

**分别测试以下动作：**
```json
{
  "pageId": "<pageId>",
  "action": "click",
  "selector": "button"
}
```

```json
{
  "pageId": "<pageId>",
  "action": "hover",
  "selector": "a"
}
```

```json
{
  "pageId": "<pageId>",
  "action": "fill",
  "selector": "input[type='text']",
  "value": "test input"
}
```

```json
{
  "pageId": "<pageId>",
  "action": "focus",
  "selector": "input[type='text']"
}
```

**预期结果：**
- 所有操作 `success: true`
- 元素正确响应
- 页面状态相应变化

**验证点：**
- ✓ 点击成功执行
- ✓ 悬停效果正确
- ✓ 输入框填写成功
- ✓ 焦点正确设置

---

#### 测试用例 4.2.2: 错误处理与多元素选择
**前置步骤：** 打开一个页面

**测试不存在的元素：**
```json
{
  "pageId": "<pageId>",
  "action": "click",
  "selector": ".non-existent-button"
}
```

**测试多个匹配元素：**
```json
{
  "pageId": "<pageId>",
  "action": "click",
  "selector": "p"
}
```

**预期结果：**
- 第一个调用：`success: false`，包含错误信息
- 第二个调用：`success: true`，点击第一个匹配的元素

**验证点：**
- ✓ 错误处理正确
- ✓ 选择第一个元素
- ✓ 多元素场景正确处理

---

#### 测试用例 4.2.3: 坐标操作与拖拽
**前置步骤：** 打开一个包含可拖拽元素的页面

**坐标点击：**
```json
{
  "pageId": "<pageId>",
  "action": "pressDown",
  "x": 100,
  "y": 100
}
```

**完整拖拽流程：**
1. `simulate_action` with `action: "pressDown"`, `selector: "#draggable"`, `x: 100`, `y: 100`
2. `simulate_action` with `action: "moveTo"`, `x: 200`, `y: 200`
3. `simulate_action` with `action: "release"`

**预期结果：**
- 坐标点击成功
- 拖拽流程所有操作都成功
- 元素被拖拽到新位置

**验证点：**
- ✓ 坐标操作成功
- ✓ pressDown和release正确工作
- ✓ 拖拽完整流程成功
- ✓ 元素移动正确

---

#### 测试用例 4.2.4: 高级移动操作
**前置步骤：** 打开一个包含多个元素的页面

**使用targetSelector移动：**
```json
{
  "pageId": "<pageId>",
  "action": "moveTo",
  "targetSelector": "button"
}
```

**非线性路径移动：**
```json
{
  "pageId": "<pageId>",
  "action": "moveTo",
  "x": 200,
  "y": 200,
  "nonlinear": true,
  "steps": 10
}
```

**预期结果：**
- 所有操作 `success: true`
- 鼠标移动到目标位置
- 非线性路径模拟真实人类移动

**验证点：**
- ✓ moveTo操作成功
- ✓ targetSelector工作正常
- ✓ 非线性移动成功
- ✓ steps参数生效
- ✓ 鼠标移动路径包含随机偏移（非线性），而非绝对的直线段

---

### 4.3 交互操作全面测试（强制执行）
**测试目标：** 验证simulate_action工具在各种交互场景下的完整性和准确性，确保所有交互操作都能正常工作。

#### 测试用例 4.3.1: 鼠标操作完整测试
**测试目标：** 验证所有鼠标操作类型的功能正确性。

**点击操作测试：**

**普通点击测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "button",
  "action": "click"
}
```

**预期结果：**
- 按钮被成功点击
- 触发相应的点击事件
- 页面状态发生变化（如果按钮有功能）

**验证点：**
- ✓ 普通点击成功
- ✓ 事件正确触发
- ✓ 页面响应正常

---

**快速连续点击测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "button",
  "action": "click"
}
```

**重复执行多次（3-5次）**

**预期结果：**
- 每次点击都成功
- 没有操作失败
- 页面正确响应每次点击

**验证点：**
- ✓ 快速点击无问题
- ✓ 无点击丢失
- ✓ 无性能问题

---

**双击操作测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "div",
  "action": "click"
}
```

**快速执行两次**

**预期结果：**
- 双击事件正确触发
- 页面响应双击操作

**验证点：**
- ✓ 双击操作成功
- ✓ 双击事件正确

---

**悬停操作测试：**
```json
{
  "pageId": "<pageId>",
  "selector": ".menu-item",
  "action": "hover"
}
```

**预期结果：**
- 元素正确触发悬停状态
- 悬停效果显示（如果有）
- 下拉菜单或提示出现（如果有）

**验证点：**
- ✓ 悬停状态正确
- ✓ 悬停效果显示
- ✓ 相关交互触发

---

**拖拽操作测试：**

**元素拖拽测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "#draggable",
  "action": "pressDown",
  "x": 100,
  "y": 100
}
```

```json
{
  "pageId": "<pageId>",
  "action": "moveTo",
  "x": 300,
  "y": 300,
  "steps": 20
}
```

```json
{
  "pageId": "<pageId>",
  "action": "release",
  "x": 300,
  "y": 300
}
```

**预期结果：**
- 元素被成功拖拽
- 拖拽过程中元素跟随鼠标
- 释放后元素停留在目标位置

**验证点：**
- ✓ 拖拽操作成功
- ✓ 拖拽过程流畅
- ✓ 释放位置正确

---

**文件拖拽测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "#drop-zone",
  "action": "pressDown",
  "x": 100,
  "y": 100
}
```

```json
{
  "pageId": "<pageId>",
  "action": "moveTo",
  "targetSelector": "#drop-zone",
  "steps": 15
}
```

```json
{
  "pageId": "<pageId>",
  "action": "release",
  "targetSelector": "#drop-zone"
}
```

**预期结果：**
- 文件被拖拽到目标区域
- 拖放事件正确触发
- 文件上传或处理开始

**验证点：**
- ✓ 文件拖拽成功
- ✓ 拖放事件正确
- ✓ 上传流程开始

---

**滚动操作测试：**

**页面滚动测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "body",
  "action": "click"
}
```

**使用JavaScript模拟滚动：**
```json
{
  "pageId": "<pageId>",
  "script": "window.scrollTo(0, 500)"
}
```

**预期结果：**
- 页面滚动到指定位置
- 滚动动画流畅
- 内容正确显示

**验证点：**
- ✓ 页面滚动成功
- ✓ 滚动位置正确
- ✓ 内容更新正常

---

**元素内滚动测试：**
```json
{
  "pageId": "<pageId>",
  "script": "document.querySelector('.scrollable').scrollTop = 200"
}
```

**预期结果：**
- 元素内部滚动到指定位置
- 滚动区域内容更新

**验证点：**
- ✓ 元素滚动成功
- ✓ 滚动位置正确

---

**右键菜单测试：**
```json
{
  "pageId": "<pageId>",
  "selector": ".context-menu-target",
  "action": "click"
}
```

**需要模拟右键点击（当前工具可能不支持，需要验证）**

**预期结果：**
- 上下文菜单出现
- 菜单项可交互

**验证点：**
- ✓ 右键菜单触发
- ✓ 菜单项可操作

**综合验证点：**
- ✓ 所有鼠标操作类型都能正常工作
- ✓ 操作响应及时准确
- ✓ 无操作失败或异常
- ✓ 性能表现良好

---

#### 测试用例 4.3.2: 键盘操作完整测试
**测试目标：** 验证各种键盘输入和快捷键操作的功能正确性。

**文本输入测试：**

**基础文本输入测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "input[type='text']",
  "action": "focus"
}
```

```json
{
  "pageId": "<pageId>",
  "selector": "input[type='text']",
  "action": "fill",
  "value": "测试文本"
}
```

**预期结果：**
- 输入框获得焦点
- 文本成功输入
- 输入框显示正确内容

**验证点：**
- ✓ 文本输入成功
- ✓ 焦点正确获得
- ✓ 内容显示正确

---

**特殊字符输入测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "input[type='text']",
  "action": "fill",
  "value": "!@#$%^&*()_+-=[]{}|;':\",./<>?"
}
```

**预期结果：**
- 特殊字符成功输入
- 没有字符丢失或错误
- 输入框正确显示所有字符

**验证点：**
- ✓ 特殊字符输入正确
- ✓ 无字符丢失
- ✓ 无编码问题

---

**长文本输入测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "textarea",
  "action": "fill",
  "value": "这是一段很长的文本，用于测试输入框处理长文本的能力。包含中文字符、英文字符、数字1234567890、标点符号等。这段文本应该能够完整输入到文本框中，并且保持格式正确。"
}
```

**预期结果：**
- 长文本完整输入
- 文本格式保持正确
- 无性能问题

**验证点：**
- ✓ 长文本完整输入
- ✓ 格式保持正确
- ✓ 性能无问题

---

**表情符号输入测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "input[type='text']",
  "action": "fill",
  "value": "😀😎👍❤️🎉🔥"
}
```

**预期结果：**
- 表情符号成功输入
- 表情符号正确显示
- 无乱码问题

**验证点：**
- ✓ 表情符号输入成功
- ✓ 显示正确
- ✓ 无乱码

---

**快捷键操作测试：**

**复制粘贴测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "input[type='text']",
  "action": "fill",
  "value": "测试文本"
}
```

**模拟Ctrl+A（全选）：**
```json
{
  "pageId": "<pageId>",
  "script": "document.activeElement.select()"
}
```

**模拟Ctrl+C（复制）和Ctrl+V（粘贴）**
（需要验证当前工具是否支持快捷键）

**预期结果：**
- 文本被正确复制和粘贴
- 剪贴板操作成功

**验证点：**
- ✓ 复制操作成功
- ✓ 粘贴操作成功
- ✓ 剪贴板工作正常

---

**撤销重做测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "input[type='text']",
  "action": "fill",
  "value": "第一次输入"
}
```

```json
{
  "pageId": "<pageId>",
  "selector": "input[type='text']",
  "action": "fill",
  "value": "第二次输入"
}
```

**模拟Ctrl+Z（撤销）**
（需要验证当前工具是否支持）

**预期结果：**
- 撤销操作恢复到上一次状态
- 重做操作恢复到撤销前的状态

**验证点：**
- ✓ 撤销操作正确
- ✓ 重做操作正确
- ✓ 状态管理正确

---

**Tab键测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "input[type='text']",
  "action": "focus"
}
```

**模拟Tab键**
（需要验证当前工具是否支持）

**预期结果：**
- 焦点移动到下一个可聚焦元素
- Tab顺序正确

**验证点：**
- ✓ Tab键操作成功
- ✓ 焦点移动正确
- ✓ Tab顺序正确

---

**Enter键测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "input[type='text']",
  "action": "fill",
  "value": "搜索内容"
}
```

**模拟Enter键**
（需要验证当前工具是否支持）

**预期结果：**
- Enter键触发表单提交或搜索
- 页面正确响应

**验证点：**
- ✓ Enter键触发正确
- ✓ 表单提交成功
- ✓ 页面响应正常

---

**Esc键测试：**
```json
{
  "pageId": "<pageId>",
  "selector": ".modal-trigger",
  "action": "click"
}
```

**模拟Esc键关闭弹窗**
（需要验证当前工具是否支持）

**预期结果：**
- 弹窗被关闭
- 页面状态恢复

**验证点：**
- ✓ Esc键关闭弹窗
- ✓ 状态正确恢复

---

**组合键测试：**

**Ctrl+Shift测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "input[type='text']",
  "action": "focus"
}
```

**模拟Ctrl+Shift**
（需要验证当前工具是否支持组合键）

**预期结果：**
- 组合键正确触发相应功能

**验证点：**
- ✓ 组合键工作正常
- ✓ 相应功能触发

---

**Alt+Tab测试：**
```json
{
  "pageId": "<pageId>",
  "script": "document.activeElement.blur()"
}
```

**模拟Alt+Tab切换窗口**
（需要验证当前工具是否支持窗口切换）

**预期结果：**
- 焦点在窗口间切换
- 焦点正确恢复

**验证点：**
- ✓ 窗口切换正确
- ✓ 焦点恢复正确

**综合验证点：**
- ✓ 所有键盘操作都能正常工作
- ✓ 输入响应准确及时
- ✓ 快捷键功能正常
- ✓ 无操作失败或异常

---

#### 测试用例 4.3.3: 表单操作完整测试
**测试目标：** 验证各种表单元素的操作功能。

**文本框操作测试：**

**输入操作测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "input[type='text']",
  "action": "fill",
  "value": "测试输入"
}
```

**预期结果：**
- 文本成功输入
- 输入框显示正确内容
- onchange事件触发

**验证点：**
- ✓ 输入成功
- ✓ 显示正确
- ✓ 事件触发

---

**清除操作测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "input[type='text']",
  "action": "focus"
}
```

```json
{
  "pageId": "<pageId>",
  "script": "document.querySelector('input[type=\\'text\\']').value = ''"
}
```

**预期结果：**
- 输入框内容被清空
- onchange事件触发

**验证点：**
- ✓ 清除成功
- ✓ 事件触发

---

**粘贴操作测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "input[type='text']",
  "action": "focus"
}
```

```json
{
  "pageId": "<pageId>",
  "script": "document.querySelector('input[type=\\'text\\']').value = '粘贴内容'"
}
```

**预期结果：**
- 内容被粘贴到输入框
- 内容格式保持正确

**验证点：**
- ✓ 粘贴成功
- ✓ 格式保持

---

**下拉选择操作测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "select",
  "action": "click"
}
```

```json
{
  "pageId": "<pageId>",
  "script": "document.querySelector('select').value = 'option2'"
}
```

**预期结果：**
- 下拉菜单展开
- 指定选项被选中
- onchange事件触发

**验证点：**
- ✓ 下拉展开成功
- ✓ 选项选中正确
- ✓ 事件触发

---

**复选框操作测试：**

**勾选操作测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "input[type='checkbox']",
  "action": "click"
}
```

**预期结果：**
- 复选框被勾选
- 状态变为checked
- onchange事件触发

**验证点：**
- ✓ 勾选成功
- ✓ 状态正确
- ✓ 事件触发

---

**取消勾选操作测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "input[type='checkbox']",
  "action": "click"
}
```

**预期结果：**
- 复选框被取消勾选
- 状态变为unchecked
- onchange事件触发

**验证点：**
- ✓ 取消勾选成功
- ✓ 状态正确
- ✓ 事件触发

---

**单选按钮操作测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "input[type='radio'][value='option1']",
  "action": "click"
}
```

```json
{
  "pageId": "<pageId>",
  "selector": "input[type='radio'][value='option2']",
  "action": "click"
}
```

**预期结果：**
- 第一次点击：第一个单选按钮被选中
- 第二次点击：第一个取消，第二个被选中
- 同组其他单选按钮自动取消

**验证点：**
- ✓ 单选逻辑正确
- ✓ 互斥关系正确
- ✓ 状态管理正确

---

**按钮操作测试：**

**普通按钮测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "button",
  "action": "click"
}
```

**预期结果：**
- 按钮被点击
- 按钮功能执行
- 页面状态更新

**验证点：**
- ✓ 点击成功
- ✓ 功能执行
- ✓ 状态更新

---

**提交按钮测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "button[type='submit']",
  "action": "click"
}
```

**预期结果：**
- 表单提交触发
- 表单验证执行
- 提交请求发送

**验证点：**
- ✓ 提交触发成功
- ✓ 验证执行正确
- ✓ 请求发送成功

---

**重置按钮测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "button[type='reset']",
  "action": "click"
}
```

**预期结果：**
- 表单被重置
- 所有字段恢复默认值
- 表单状态清空

**验证点：**
- ✓ 重置成功
- ✓ 默认值恢复
- ✓ 状态清空

---

**文件上传操作测试：**
```json
{
  "pageId": "<pageId>",
  "selector": "input[type='file']",
  "action": "click"
}
```

**预期结果：**
- 文件选择对话框打开
- 用户可以选择文件
- 文件被选中并准备上传

**验证点：**
- ✓ 对话框打开成功
- ✓ 文件选择功能正常
- ✓ 上传准备就绪

**综合验证点：**
- ✓ 所有表单操作都能正常工作
- ✓ 表单验证逻辑正确
- ✓ 数据提交成功
- ✓ 无操作失败或异常

---

#### 测试用例 4.3.4: 搜索功能完整测试（强制执行）
**测试目标：** 验证在各种真实网站上执行搜索操作的完整流程。

**花瓣网搜索测试：**

**步骤1：打开花瓣网**
```json
{
  "url": "https://huaban.com",
  "browser": "chrome"
}
```

**步骤2：定位搜索框**
```json
{
  "pageId": "<pageId>",
  "selector": ".search-input"
}
```

**步骤3：输入搜索关键词**
```json
{
  "pageId": "<pageId>",
  "selector": ".search-input",
  "action": "fill",
  "value": "UI设计"
}
```

**步骤4：点击搜索按钮**
```json
{
  "pageId": "<pageId>",
  "selector": ".search-button",
  "action": "click"
}
```

**步骤5：验证搜索结果**
```json
{
  "pageId": "<pageId>",
  "script": "document.querySelectorAll('.result-item').length"
}
```

**步骤6：清空搜索框**
```json
{
  "pageId": "<pageId>",
  "selector": ".search-input",
  "action": "fill",
  "value": ""
}
```

**预期结果：**
- 花瓣网成功打开
- 搜索框可定位和操作
- 搜索关键词成功输入
- 搜索结果正确显示
- 清空操作成功

**验证点：**
- ✓ 花瓣网搜索功能正常
- ✓ 搜索结果准确
- ✓ 操作流程完整
- ✓ 无性能问题

---

**站酷搜索测试：**

**步骤1：打开站酷**
```json
{
  "url": "https://www.zcool.com.cn",
  "browser": "chrome"
}
```

**步骤2：定位搜索框**
```json
{
  "pageId": "<pageId>",
  "selector": ".search-box"
}
```

**步骤3：输入搜索关键词**
```json
{
  "pageId": "<pageId>",
  "selector": ".search-box",
  "action": "fill",
  "value": "平面设计"
}
```

**步骤4：点击搜索按钮**
```json
{
  "pageId": "<pageId>",
  "selector": ".search-btn",
  "action": "click"
}
```

**步骤5：验证搜索结果**
```json
{
  "pageId": "<pageId>",
  "script": "document.querySelectorAll('.search-result').length"
}
```

**步骤6：测试搜索建议功能**
```json
{
  "pageId": "<pageId>",
  "selector": ".search-box",
  "action": "fill",
  "value": "平"
}
```

**预期结果：**
- 站酷成功打开
- 搜索框可操作
- 搜索功能正常
- 搜索建议出现
- 结果显示正确

**验证点：**
- ✓ 站酷搜索功能正常
- ✓ 搜索建议功能正常
- ✓ 结果准确显示
- ✓ 交互体验良好

---

**百度搜索测试：**

**步骤1：打开百度**
```json
{
  "url": "https://www.baidu.com",
  "browser": "chrome"
}
```

**步骤2：定位搜索框**
```json
{
  "pageId": "<pageId>",
  "selector": "#kw"
}
```

**步骤3：输入搜索内容**
```json
{
  "pageId": "<pageId>",
  "selector": "#kw",
  "action": "fill",
  "value": "浏览器测试"
}
```

**步骤4：点击搜索按钮**
```json
{
  "pageId": "<pageId>",
  "selector": "#su",
  "action": "click"
}
```

**步骤5：验证搜索结果**
```json
{
  "pageId": "<pageId>",
  "script": "document.querySelectorAll('.result').length"
}
```

**步骤6：测试相关搜索**
```json
{
  "pageId": "<pageId>",
  "script": "document.querySelectorAll('.related-search').length"
}
```

**步骤7：测试搜索历史**
```json
{
  "pageId": "<pageId>",
  "selector": "#kw",
  "action": "focus"
}
```

**预期结果：**
- 百度成功打开
- 搜索功能正常
- 相关搜索显示
- 搜索历史显示
- 结果准确完整

**验证点：**
- ✓ 百度搜索功能完整
- ✓ 相关搜索正常
- ✓ 搜索历史正常
- ✓ 搜索结果准确

- 必须要确保真的搜索到东西！

---

**必应搜索测试：**

**步骤1：打开必应**
```json
{
  "url": "https://cn.bing.com",
  "browser": "chrome"
}
```

**步骤2：定位搜索框**
```json
{
  "pageId": "<pageId>",
  "selector": "#sb_form_q"
}
```

**步骤3：输入搜索内容**
```json
{
  "pageId": "<pageId>",
  "selector": "#sb_form_q",
  "action": "fill",
  "value": "测试工具"
}
```

**步骤4：执行搜索**
```json
{
  "pageId": "<pageId>",
  "selector": "#sb_form_go",
  "action": "click"
}
```

**步骤5：验证搜索结果**
```json
{
  "pageId": "<pageId>",
  "script": "document.querySelectorAll('.b_algo').length"
}
```

**步骤6：测试搜索过滤器**
```json
{
  "pageId": "<pageId>",
  "selector": ".filter-news",
  "action": "click"
}
```

**预期结果：**
- 必应成功打开
- 搜索功能正常
- 搜索结果准确
- 过滤器功能正常

**验证点：**
- ✓ 必应搜索功能完整
- ✓ 搜索过滤器正常
- ✓ 结果准确显示
- ✓ 交互体验良好

---

**其他搜索功能测试：**

**高级搜索测试：**
- 验证高级搜索选项
- 测试筛选条件
- 验证搜索范围限制

**图片搜索测试：**
```json
{
  "pageId": "<pageId>",
  "selector": ".image-search",
  "action": "click"
}
```

**验证点：**
- ✓ 图片搜索功能正常
- ✓ 图片显示正确
- ✓ 图片加载完整

---

**视频搜索测试：**
```json
{
  "pageId": "<pageId>",
  "selector": ".video-search",
  "action": "click"
}
```

**验证点：**
- ✓ 视频搜索功能正常
- ✓ 视频列表正确
- ✓ 播放功能正常

---

**新闻搜索测试：**
```json
{
  "pageId": "<pageId>",
  "selector": ".news-search",
  "action": "click"
}
```

**验证点：**
- ✓ 新闻搜索功能正常
- ✓ 新闻内容准确
- ✓ 时间排序正确

**综合验证点：**
- ✓ 所有搜索功能都能正常工作
- ✓ 搜索结果准确完整
- ✓ 搜索建议和历史正常
- ✓ 高级搜索功能正常
- ✓ 各类型搜索都能正常
- ✓ 无功能性问题或异常

---