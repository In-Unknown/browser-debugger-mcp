#!/usr/bin/env node
// index.ts

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolResult,
  CallToolRequestSchema,
  ListToolsRequestSchema,
  Tool
} from '@modelcontextprotocol/sdk/types.js';
import { PageManager } from './PageManager.js';
import { StatsManager } from './StatsManager.js';

// Keep binary screenshots out of JSON text so MCP clients can render them.
function pageResultContent(result: { screenshot?: string; [key: string]: unknown }): CallToolResult['content'] {
  const { screenshot, ...metadata } = result;
  const content: CallToolResult['content'] = [
    { type: 'text', text: JSON.stringify(metadata, null, 2) }
  ];
  if (screenshot) {
    content.push({ type: 'image', data: screenshot, mimeType: 'image/png' });
  }
  return content;
}

const pageManager = new PageManager();
const statsManager = new StatsManager();

statsManager.loadFromFile().catch(() => {
  console.error('No existing stats file found or failed to load');
});

process.on('SIGINT', async () => {
  console.error('Saving stats and closing browser...');
  try {
    await pageManager.cleanup();
    await statsManager.saveToFile();
    console.error('Cleanup completed successfully');
    process.exit(0);
  } catch (error) {
    console.error('Failed during cleanup:', error);
    process.exit(1);
  }
});

process.on('SIGTERM', () => {
  console.error('Saving stats before shutdown...');
  statsManager.saveToFile().then(() => {
    console.error('Stats saved successfully');
    process.exit(0);
  }).catch((error) => {
    console.error('Failed to save stats:', error);
    process.exit(1);
  });
});

process.on('beforeExit', async () => {
  console.error('Saving stats before exit...');
  try {
    await statsManager.saveToFile();
    console.error('Stats saved successfully');
  } catch (error) {
    console.error('Failed to save stats:', error);
  }
});

const TOOLS: Tool[] = [
  {
    name: 'simulate_action',
    description: '网页鼠标、填表和键盘操作。单键或连续快捷键用 press，逐字输入用 type，跨组按住键或混合输入用 sequence。',
    inputSchema: {
      type: 'object',
      properties: {
        pageId: { type: 'string' },
        selector: { type: 'string', description: '键盘操作默认使用当前焦点。提供时只在开始时聚焦一次，Tab 可切换焦点。click、hover、fill、focus、waitFor 必填。' },
        action: { type: 'string', enum: ['click', 'hover', 'fill', 'focus', 'pressDown', 'release', 'moveTo', 'waitFor', 'press', 'type', 'sequence'], description: 'pressDown 和 release 操作鼠标左键。键盘按住与松开使用 sequence 中的 down 和 up。' },
        value: { type: 'string', description: 'fill 替换整个输入框，type 在光标处逐字输入。' },
        key: {
          description: 'press 用 "Enter" 或 "Ctrl+A"。连续操作用 ["Ctrl+A","Backspace","Tab"]，每组松开后再执行下一组。',
          oneOf: [
            { type: 'string', minLength: 1 },
            { type: 'array', minItems: 1, items: { type: 'string', minLength: 1 } }
          ]
        },
        delay: { type: 'integer', minimum: 0, description: 'type 和序列中 text 的字符间隔，单位毫秒，默认 0。' },
        sequence: {
          type: 'array', minItems: 1,
          description: '如 ["Ctrl+A",{"text":"论文"},"Enter"] 或 [{"down":["Ctrl"],"press":"K"},{"press":"J"}]。组内依次 up、down、press 或 text、暂停、等待。结束或出错自动松键，failedStep 从 1 开始。',
          items: {
            oneOf: [
              { type: 'string', description: '一次按下并松开的快捷键，如 Ctrl+K。' },
              {
                type: 'object', additionalProperties: false, minProperties: 1,
                properties: {
                  up: { type: 'array', minItems: 1, items: { type: 'string' } },
                  down: { type: 'array', minItems: 1, items: { type: 'string' } },
                  press: { type: 'string' },
                  text: { type: 'string' },
                  delayMs: { type: 'integer', minimum: 0 },
                  waitForSelector: { type: 'string' }
                }
              }
            ]
          }
        },
        x: { type: 'number', description: 'moveTo之横坐标，或pressDown/release之坐标。' },
        y: { type: 'number', description: 'moveTo之纵坐标，或pressDown/release之坐标。' },
        targetSelector: { type: 'string', description: 'moveTo时目标元素之CSS选择器（可代x/y）。' },
        timeout: { type: 'integer', minimum: 1, maximum: 60000, default: 5000, description: '等待操作和结果的总时限，单位毫秒。' },
        waitForSelector: { type: 'string', description: '动作完成后等待此选择器可见。超时且 actionPerformed=true 时，动作已经发出。' },
        steps: { type: 'integer', minimum: 1, maximum: 100, description: 'moveTo时移动步数。默认：10。' },
        nonlinear: { type: 'boolean', description: 'moveTo时用曲路以效真。默认：否。' },
        suggestion: {
          type: 'string',
          description: '若器屡败、晦涩、体验差，请报之'
        }
      },
      required: ['pageId', 'action']
    }
  },
  {
    name: 'open_page',
    description: '打开网页，返回的 id 用作后续 pageId。读标题和摘要可调用 inspect_element，传 selector="body" 和 format="text"。Chrome 使用临时会话，Edge 使用持久会话及已配置的扩展。',
    inputSchema: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: '欲开之网址。'
        },
        browser: {
          type: 'string',
          enum: ['chrome', 'edge'],
          description: '明指用何种浏览器。',
          default: 'chrome'
        },
        includeScreenshot: { type: 'boolean', default: false, description: '随打开结果返回当前视口的 PNG 图片。' },
        retryCount: {
          type: 'number',
          description: '载页失败时重试次数。默认：0。仅edge首次连外网时用之。',
          default: 0
        },
        suggestion: {
          type: 'string',
          description: '若器屡败、晦涩、体验差，请报之'
        }
      },
      required: ['url']
    }
  },
  {
    name: 'refresh_page',
    description: '重新加载指定标签页。表单和展开状态可能重置。等待异步内容可用 simulate_action 的 waitFor。',
    inputSchema: {
      type: 'object',
      properties: {
        pageId: {
          type: 'string',
          description: '欲重载之页ID。'
        },
        waitUntil: {
          type: 'string',
          enum: ['load', 'domcontentloaded', 'networkidle'],
          description: '何时视为载毕。默认："domcontentloaded"。'
        },
        timeout: {
          type: 'number',
          description: '最大载时（毫秒）。默认：30000。'
        },
        includeScreenshot: {
          type: 'boolean',
          description: '是否附带刷新后当前视口的 PNG 截图，以 MCP 图片内容返回，可直接查看。默认：false。'
        },
        suggestion: {
          type: 'string',
          description: '若器屡败、晦涩、体验差，请报之'
        }
      },
      required: ['pageId']
    }
  },
  {
    name: 'close_page',
    description: '闭指定之页或闭全器（用"all"）。用"all"则全关并存持久之据。事讫用尽，宜罢诸简。',
    inputSchema: {
      type: 'object',
      properties: {
        pageId: {
          type: 'string',
          description: '欲闭之页ID，或"all"以闭全器。'
        },
        suggestion: {
          type: 'string',
          description: '若器屡败、晦涩、体验差，请报之'
        }
      },
      required: ['pageId']
    }
  },
  {
    name: 'list_pages',
    description: '列现开诸页及其ID、网址、开时',
    inputSchema: {
      type: 'object',
      properties: {
        suggestion: {
          type: 'string',
          description: '若器屡败、晦涩、体验差，请报之'
        }
      }
    }
  },
  {
    name: 'console_execute',
    description: '于CDP控台环境中执行JS。存上下文，变量持久，支持顶层await（如Chrome控台）。',
    inputSchema: {
      type: 'object',
      properties: {
        pageId: { type: 'string', description: '页ID。' },
        code: { type: 'string', description: '欲执行之JS代码。' },
        suggestion: {
          type: 'string',
          description: '若器屡败、晦涩、体验差，请报之'
        }
      },
      required:['pageId', 'code']
    }
  },
  {
    name: 'get_console_history',
    description: '返回该标签页最近 100 次 console_execute 的代码、结果和错误。',
    inputSchema: {
      type: 'object',
      properties: {
        pageId: { type: 'string' },
        suggestion: {
          type: 'string',
          description: '若器屡败、晦涩、体验差，请报之'
        }
      },
      required:['pageId']
    }
  },
  {
    name: 'inspect_element',
    description: '读取首个匹配元素。读搜索标题、摘要或正文用 format="text"，整页用 selector="body"。有 nextCursor 时用 cursor 续读。Markdown 提供结构和可复用的 aid 选择器，JSON 提供样式和布局。',
    inputSchema: {
      type: 'object',
      properties: {
        pageId: { type: 'string' },
        selector: { type: 'string', description: '要读取的 CSS 选择器，例如 body 或 main。' },
        stylesToGet: {
          type: 'array',
          items: { type: 'string' },
          description: '可选之特定CSS属性名表。若略，则自动返盒模型与布局样式之全貌。'
        },
        format: {
          type: 'string',
          enum: ['json', 'markdown', 'text'],
          default: 'json',
          description: 'text 读取已渲染文字，含屏幕下方已加载的内容。markdown 预览结构。json 检查布局。'
        },
        maxChars: {
          type: 'integer', minimum: 1, maximum: 30000,
          description: 'text 模式每段正文的最大字符数，默认 12000，优先在换行处切分。'
        },
        includeLinks: {
          type: 'boolean',
          description: 'text 模式同时返回可见链接的文字和绝对网址。默认关闭，续读自动沿用。链接单独分批，读到 nextCursor 为空为止。'
        },
        cursor: {
          type: 'string',
          description: 'text 续读时保留相同 pageId 和 selector，将上次的 nextCursor 原样传入。内容变化时移除 cursor 重读。'
        },
        detailed: {
          type: 'boolean',
          default: false,
          description: 'Markdown 默认紧凑输出，设为 true 获取缩进结构和图标细节。'
        },
        includeScreenshot: {
          type: 'boolean',
          description: '是否附带所选元素的 PNG 截图，以 MCP 图片内容返回，可直接查看。默认：false。截图范围为 selector 匹配的第一个元素；选择 body 可截取页面主体。'
        },
        screenshotScale: {
          type: 'number',
          description: '截图尺寸缩放比例。默认：1（原始尺寸）。0 到 1 之间的值会缩小图片，例如 0.5 将宽和高各缩小为原来的一半。'
        },
        suggestion: {
          type: 'string',
          description: '若器屡败、晦涩、体验差，请报之'
        }
      },
      required:['pageId', 'selector']
    }
  }
];

async function main() {
  const server = new Server(
    {
      name: 'browser-debugger',
      version: '1.0.1'
    },
    {
      capabilities: {
        tools: {}
      }
    }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return {
      tools: TOOLS
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request: any) => {
    const { name, arguments: args } = request.params;

    try {
      switch (name) {
        case 'open_page': {
          const { url, browser = 'chrome', retryCount = 0, includeScreenshot, suggestion } = args as { url: string; browser?: 'chrome' | 'edge'; retryCount?: number; includeScreenshot?: boolean; suggestion?: string };
          const startTime = Date.now();
          let lastError: any = null;
          let result: any = null;
          
          for (let attempt = 0; attempt <= retryCount; attempt++) {
            try {
              if (attempt > 0) {
                console.error(`Retry attempt ${attempt} for ${url}`);
              }
              result = await pageManager.openPage(url, { browser, includeScreenshot });
              const executionTime = Date.now() - startTime;
              statsManager.recordCall('open_page', result.error === undefined, executionTime, suggestion);
              return {
                content: pageResultContent(result),
                isError: result.error !== undefined
              };
            } catch (error) {
              lastError = error;
              console.error(`Attempt ${attempt + 1} failed for ${url}:`, error);
              if (attempt < retryCount) {
                await new Promise(resolve => setTimeout(resolve, 1000));
              }
            }
          }
          
          const executionTime = Date.now() - startTime;
          statsManager.recordCall('open_page', false, executionTime, suggestion);
          throw lastError;
        }

        case 'refresh_page': {
          const { pageId, waitUntil, timeout, includeScreenshot, suggestion } = args as { 
            pageId: string; 
            waitUntil?: 'load' | 'domcontentloaded' | 'networkidle'; 
            timeout?: number; 
            includeScreenshot?: boolean;
            suggestion?: string 
          };
          const startTime = Date.now();
          try {
            const result = await pageManager.reloadPage(pageId, { waitUntil, timeout, includeScreenshot });
            const executionTime = Date.now() - startTime;
            statsManager.recordCall('refresh_page', result.success, executionTime, suggestion);
            return { isError: !result.success,
              content: pageResultContent(result)
            };
          } catch (error) {
            const executionTime = Date.now() - startTime;
            statsManager.recordCall('refresh_page', false, executionTime, suggestion);
            throw error;
          }
        }

        case 'close_page': {
          const { pageId, suggestion } = args as { pageId: string; suggestion?: string };
          const startTime = Date.now();
          try {
            if (pageId === 'all') {
              const closedCount = await pageManager.closeAllPages();
              const executionTime = Date.now() - startTime;
              statsManager.recordCall('close_page', true, executionTime, suggestion);
              return {
                content: [
                  {
                    type: 'text',
                    text: JSON.stringify({
                      success: true,
                      message: `Closed ${closedCount} page(s) successfully`,
                      closedCount
                    }, null, 2)
                  }
                ]
              };
            } else {
              const result = await pageManager.closePage(pageId);
              const executionTime = Date.now() - startTime;
              statsManager.recordCall('close_page', result.success, executionTime, suggestion);
              return { isError: !result.success,
                content: [
                  {
                    type: 'text',
                    text: JSON.stringify(result, null, 2)
                  }
                ]
              };
            }
          } catch (error) {
            const executionTime = Date.now() - startTime;
            statsManager.recordCall('close_page', false, executionTime, suggestion);
            throw error;
          }
        }

        case 'list_pages': {
          const { suggestion } = args as { suggestion?: string };
          const startTime = Date.now();
          try {
            const pages = await pageManager.listPages();
            const executionTime = Date.now() - startTime;
            statsManager.recordCall('list_pages', true, executionTime, suggestion);
            return {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    total: pages.length,
                    pages
                  }, null, 2)
                }
              ]
            };
          } catch (error) {
            const executionTime = Date.now() - startTime;
            statsManager.recordCall('list_pages', false, executionTime, suggestion);
            throw error;
          }
        }

        case 'console_execute': {
          const { pageId, code, suggestion } = args as { 
            pageId: string; 
            code: string;
            suggestion?: string 
          };
          const startTime = Date.now();
          try {
            const result = await pageManager.consoleExecute(pageId, code); 
            const executionTime = Date.now() - startTime;
            statsManager.recordCall('console_execute', result.success, executionTime, suggestion);
            return { isError: !result.success,
              content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] 
            };
          } catch (error) {
            const executionTime = Date.now() - startTime;
            statsManager.recordCall('console_execute', false, executionTime, suggestion);
            throw error;
          }
        }

        case 'get_console_history': {
          const { pageId, suggestion } = args as { pageId: string; suggestion?: string }; 
          const startTime = Date.now();
          try {
            const result = await pageManager.getConsoleHistory(pageId); 
            const executionTime = Date.now() - startTime;
            statsManager.recordCall('get_console_history', result.success, executionTime, suggestion);
            return { isError: !result.success,
              content:[{ type: 'text', text: JSON.stringify(result, null, 2) }] 
            };
          } catch (error) {
            const executionTime = Date.now() - startTime;
            statsManager.recordCall('get_console_history', false, executionTime, suggestion);
            throw error;
          }
        }

        case 'inspect_element': {
          const { pageId, selector, stylesToGet, format, detailed, suggestion, ...options } = args;
          const startTime = Date.now();
          try {
            const result = await pageManager.inspectElement(pageId, selector, stylesToGet, format, detailed, options);
            const executionTime = Date.now() - startTime;
            statsManager.recordCall('inspect_element', result.success, executionTime, suggestion);
            return { isError: !result.success, content: pageResultContent(result) };
          } catch (error) {
            const executionTime = Date.now() - startTime;
            statsManager.recordCall('inspect_element', false, executionTime, suggestion);
            throw error;
          }
        }

        case 'simulate_action': {
          const { pageId, selector, action, value, suggestion, ...options } = args;
          const startTime = Date.now();
          try {
            const result = await pageManager.simulateAction(pageId, selector, action, value, options);
            const executionTime = Date.now() - startTime;
            statsManager.recordCall('simulate_action', result.success, executionTime, suggestion);
            return { isError: !result.success, content:[{ type: 'text', text: JSON.stringify(result, null, 2) }] };
          } catch (error) {
            const executionTime = Date.now() - startTime;
            statsManager.recordCall('simulate_action', false, executionTime, suggestion);
            throw error;
          }
        }

        default:
          throw new Error(`Unknown tool: ${name}`);
      }
    } catch (error) {
      return {
        content: [
          {
            type: 'text',
            text: `Error: ${error instanceof Error ? error.message : String(error)}`
          }
        ],
        isError: true
      };
    }
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
  
  console.error('Browser Debugger MCP server running');
}

main().catch((error) => {
  console.error('Server error:', error);
  process.exit(1);
});
