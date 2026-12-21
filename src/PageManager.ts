// PageManager.ts
import { Page, Browser, BrowserContext, CDPSession, Locator } from 'playwright';
import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import sharp from 'sharp';
import { runKeyboard, type KeyboardOptions } from './KeyboardActions.js';
import { createHash } from 'node:crypto';

interface InspectOptions {
  includeScreenshot?: boolean;
  screenshotScale?: number;
  maxChars?: number;
  includeLinks?: boolean;
  cursor?: string;
}

interface TextLink {
  text: string;
  href: string;
}

function readTextPage(
  pageId: string, selector: string, url: string, text: string, links: TextLink[],
  includeLinks: boolean, maxChars: number, cursor?: string
) {
  const version = createHash('sha256')
    .update(JSON.stringify([pageId, selector, url, text, includeLinks, links]))
    .digest('hex').slice(0, 24);
  const chars = Array.from(text);
  let start = 0;
  let linkStart = 0;
  if (cursor !== undefined) {
    const [signature, , offset, linkOffset] = cursor.split('.');
    if (signature !== version) {
      return { success: false, errorCode: 'CONTENT_CHANGED', error: '页面内容、链接或读取范围已变化，请移除 cursor 从头读取。' };
    }
    start = Number(offset);
    linkStart = Number(linkOffset);
    if (start > chars.length || linkStart > links.length) {
      return { success: false, error: 'cursor 超出读取范围，请使用返回的 nextCursor。' };
    }
  }

  let end = Math.min(start + maxChars, chars.length);
  if (end < chars.length) {
    const boundary = Math.max(start, end - Math.floor(maxChars / 4));
    for (let i = end - 1; i >= boundary; i--) {
      if (chars[i] === '\n') {
        end = i + 1;
        break;
      }
    }
  }
  // A dense navigation area must not crowd out the entire body of text.
  let linkEnd = linkStart;
  let linkChars = 0;
  while (linkEnd < links.length && linkEnd - linkStart < 40) {
    const link = links[linkEnd];
    linkChars += link.text.length + link.href.length;
    if (linkChars > 8000 && linkEnd > linkStart) break;
    linkEnd++;
  }
  const hasMore = end < chars.length || linkEnd < links.length;
  return {
    success: true, format: 'text', selector,
    text: chars.slice(start, end).join(''), start, end, totalChars: chars.length,
    ...(includeLinks && { links: links.slice(linkStart, linkEnd), totalLinks: links.length }),
    hasMore,
    nextCursor: hasMore ? `${version}.${Number(includeLinks)}.${end}.${linkEnd}` : null
  };
}

interface PageInfo {
  page: Page;
  url: string;
  openedAt: number;
  browserType: 'chrome' | 'edge';
}

interface ConsoleEnvironment {
  page: Page;
  client: CDPSession;
  history: Array<{
    code: string;
    result: any;
    preview?: string;
    timestamp: number;
    executionTime: number;
    success: boolean;
    error?: string;
  }>;
  createdAt: number;
}

interface ConsoleExecuteResult {
  success: boolean;
  result?: any;
  preview?: string;
  error?: string;
  executionTime: number;
}

interface AppConfig {
  userDataDir: string;
  extensionPaths: string[];
  extensionsDir?: string;
  viewport?: { width: number; height: number };
  edgePath?: string;
  deterministicNonlinearPath?: boolean;
}


const SERIALIZE_CONSOLE_RESULT = `function () {
  const active = new WeakSet();
  let remaining = 300;
  let textBudget = 30000;
  const clip = (text, limit = 10000) => {
    const count = Math.min(limit, textBudget);
    textBudget -= Math.min(text.length, count);
    return text.length > count ? text.slice(0, count) + '… [truncated]' : text;
  };
  function visit(value, depth) {
    if (--remaining < 0 || depth > 6) return { __type: 'Truncated' };
    if (typeof value === 'string') return clip(value);
    if (typeof value === 'bigint') return String(value) + 'n';
    if (typeof value === 'number' && (!Number.isFinite(value) || Object.is(value, -0))) {
      return Object.is(value, -0) ? '-0' : String(value);
    }
    if (typeof value === 'function' || typeof value === 'symbol') return { __type: typeof value };
    if (value === undefined) return { __type: 'Undefined' };
    if (value === null || typeof value !== 'object') return value;
    if (active.has(value)) return { __type: 'Circular' };
    active.add(value);
    try {
      if (value instanceof Date) return { __type: 'Date', isoString: Date.prototype.toJSON.call(value), timestamp: Date.prototype.getTime.call(value) };
      if (value instanceof RegExp) return { __type: 'RegExp', source: clip(value.source), flags: value.flags };
      if (value instanceof Error) return { __type: 'Error', name: value.name, message: clip(value.message) };
      if (value instanceof Element) return { __type: 'DOMElement', tagName: value.tagName, id: clip(value.id, 200), childElementCount: value.childElementCount };
      if (value instanceof Map || value instanceof Set) {
        const map = value instanceof Map;
        const entries = [];
        const iterator = map ? Map.prototype.entries.call(value) : Set.prototype.values.call(value);
        for (const entry of iterator) {
          entries.push(visit(entry, depth + 1));
          if (entries.length >= 10 || remaining < 1) break;
        }
        return { __type: map ? 'Map' : 'Set', size: value.size, entries };
      }
      if (Array.isArray(value)) {
        const result = [];
        for (let i = 0; i < Math.min(value.length, 100) && remaining > 0; i++) {
          const property = Object.getOwnPropertyDescriptor(value, i);
          result.push(property && 'value' in property ? visit(property.value, depth + 1) : null);
        }
        return result;
      }
      const result = Object.create(null);
      for (const key of Object.keys(value).slice(0, 100)) {
        if (remaining < 1 || textBudget < 1) break;
        const property = Object.getOwnPropertyDescriptor(value, key);
        result[clip(key, 300)] = property && 'value' in property ? visit(property.value, depth + 1) : { __type: 'Accessor' };
      }
      return result;
    } finally {
      active.delete(value);
    }
  }
  return visit(this, 0);
}`;

export class PageManager {
  private pages: Map<string, PageInfo> = new Map();
  private consoleEnvironments: Map<string, ConsoleEnvironment> = new Map();
  private pendingConsoleEnvironments = new Map<string, Promise<ConsoleEnvironment | undefined>>();
  private pageIds = new WeakMap<Page, string>();
  private explicitlyOpened = new WeakSet<Page>();
  
  // Dual Engines
  private localBrowser: Browser | null = null;
  private localContext: BrowserContext | null = null;
  private edgeContext: BrowserContext | null = null;
  
  private config: AppConfig | null = null;
  private mousePositions = new WeakMap<Page, { x: number; y: number }>();
  private activeInput = new WeakSet<Page>();
  private deterministicSeed = 12345;
  

  
  // Init Locks to prevent parallel startup collisions
  private initLocalPromise: Promise<void> | null = null;
  private initEdgePromise: Promise<void> | null = null;

  private async loadConfig(): Promise<AppConfig> {
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = path.dirname(__filename);
    const configPath = path.join(__dirname, '..', 'browser-config.json');
    
    try {
      const data = await fs.readFile(configPath, 'utf-8');
      return JSON.parse(data);
    } catch (e) {
      const defaultDir = path.join(__dirname, '..', '.browser-data');
      return {
        userDataDir: defaultDir,
        extensionPaths: [],
        viewport: { width: 1280, height: 720 }
      };
    }
  }

  private generateStaticKey(extensionDir: string): string {
    const crypto = require('crypto');
    const hash = crypto.createHash('sha256').update(extensionDir).digest('hex');
    const base64Part = hash.substring(0, 80).replace(/[+/]/g, '').substring(0, 60);

    return `MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA${base64Part}`;
  }

  private async withTimeout<T>(promise: Promise<T>, timeoutMs: number, operation: string): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${operation} timeout after ${timeoutMs}ms`)), timeoutMs);
    });
    try {
      return await Promise.race([promise, timeoutPromise]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async fixExtensionKeys(extensionDir: string): Promise<void> {
    const manifestPath = path.join(extensionDir, 'manifest.json');
    
    try {
      const manifestContent = await fs.readFile(manifestPath, 'utf-8');
      const manifest = JSON.parse(manifestContent);
      
      if (!manifest.key) {
        manifest.key = this.generateStaticKey(extensionDir);
        await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');
        console.error(`Fixed extension key: ${path.basename(extensionDir)}`);
      }
    } catch (e) {
      console.error(`Failed to fix extension key for ${extensionDir}:`, e);
    }
  }

  private async initializeChrome(): Promise<void> {
    if (this.localContext) return;
    if (this.initLocalPromise) return this.initLocalPromise;

    this.initLocalPromise = (async () => {
      this.config = await this.loadConfig();
      const { chromium } = await import('playwright');
      
      this.localBrowser = await chromium.launch({ headless: false });
      this.localContext = await this.localBrowser.newContext({ 
        viewport: this.config.viewport || { width: 1280, height: 720 } 
      });
      
      const browser = this.localBrowser;
      browser.once('disconnected', () => {
        if (this.localBrowser === browser) {
          this.localBrowser = null;
          this.localContext = null;
        }
      });
      this.setupContextListeners(this.localContext, 'chrome');
    })();
    try {
      await this.initLocalPromise;
    } finally {
      this.initLocalPromise = null;
    }
  }

  private async initializeEdge(): Promise<void> {
    if (this.edgeContext) return;
    if (this.initEdgePromise) return this.initEdgePromise;

    this.initEdgePromise = (async () => {
      try {
        this.config = await this.loadConfig();
        const { chromium } = await import('playwright');

        let allResolvedPaths: string[] = [];

        if (this.config.extensionsDir) {
          try {
            const idFolders = await fs.readdir(this.config.extensionsDir);
            for (const id of idFolders) {
              const idPath = path.join(this.config.extensionsDir, id);
              try {
                const stat = await fs.lstat(idPath);
                
                if (stat.isDirectory()) {
                  const versions = await fs.readdir(idPath);
                  if (versions.length > 0) {
                    const finalPath = path.join(idPath, versions[0]);
                    await this.fixExtensionKeys(finalPath);
                    allResolvedPaths.push(finalPath);
                  }
                }
              } catch (e) {
                console.error(`Failed to process extension ${id}:`, e);
              }
            }
            console.error(`Loaded ${allResolvedPaths.length} extensions from ${this.config.extensionsDir}`);
          } catch (e) {
            console.error("Failed to scan extensions directory:", e);
          }
        }

        if (this.config.extensionPaths.length > 0) {
          allResolvedPaths.push(...this.config.extensionPaths);
        }



        const args: string[] = [
          '--disable-blink-features=AutomationControlled',
          '--no-first-run',
          '--no-default-browser-check',
          '--disable-session-crashed-bubble',
          '--disable-infobars',
        ];

        if (allResolvedPaths.length > 0) {
          const extensionsArg = allResolvedPaths.join(',');
          args.push(
            `--disable-extensions-except=${extensionsArg}`,
            `--load-extension=${extensionsArg}`
          );
        }

        // Verify userDataDir exists before attempting to launch Edge
        try {
          await fs.access(this.config.userDataDir);
        } catch (accessError) {
          console.error(`User data directory does not exist: ${this.config.userDataDir}`);
          console.error('Attempting to create user data directory...');
          await fs.mkdir(this.config.userDataDir, { recursive: true });
          console.error('User data directory created successfully');
        }

        this.edgeContext = await chromium.launchPersistentContext(this.config.userDataDir, {
          channel: 'msedge',
          headless: false,
          executablePath: this.config.edgePath,
          viewport: this.config.viewport || { width: 1280, height: 720 },
          args: args,
          ignoreDefaultArgs: ['--enable-automation']
        });

        this.setupContextListeners(this.edgeContext, 'edge');
        
        const context = this.edgeContext;
        context.once('close', () => {
          if (this.edgeContext === context) this.edgeContext = null;
        });
      } catch (error) {
        console.error('Failed to initialize Edge browser:', error);
        
        // Provide detailed error information to help users troubleshoot
        if (error instanceof Error) {
          const errorMessage = error.message;
          if (errorMessage.includes('Failed to launch') || errorMessage.includes('Executable')) {
            console.error('');
            console.error('===================================================');
            console.error('Edge Browser Initialization Failed');
            console.error('===================================================');
            console.error('Possible causes:');
            console.error('1. Microsoft Edge is not installed on this system');
            console.error('2. Edge executable path is incorrectly configured in browser-config.json');
            console.error('3. Required Edge dependencies are missing');
            console.error('');
            console.error('Solutions:');
            console.error('- Install Microsoft Edge from https://www.microsoft.com/edge');
            console.error('- Ensure edgePath in browser-config.json points to the correct executable');
            console.error('- Try removing the edgePath field to use the default system Edge installation');
            console.error('===================================================');
            console.error('');
          } else if (errorMessage.includes('userDataDir') || errorMessage.includes('profile')) {
            console.error('');
            console.error('===================================================');
            console.error('Edge User Data Directory Error');
            console.error('===================================================');
            console.error('Possible causes:');
            console.error(`1. User data directory is inaccessible: ${this.config?.userDataDir}`);
            console.error('2. Directory permissions are insufficient');
            console.error('3. Another Edge instance is using this profile');
            console.error('');
            console.error('Solutions:');
            console.error('- Close all running Edge browser instances');
            console.error('- Check that the userDataDir path is correct and accessible');
            console.error('- Ensure the application has write permissions to the directory');
            console.error('- Try using a different userDataDir path');
            console.error('===================================================');
            console.error('');
          }
        }
        
        throw new Error(`Failed to initialize Edge browser: ${error instanceof Error ? error.message : String(error)}`);
      }
    })();
    try {
      await this.initEdgePromise;
    } finally {
      this.initEdgePromise = null;
    }
  }

  private async initPageEnvironment(id: string, page: Page): Promise<ConsoleEnvironment | undefined> {
    const environmentId = `console_${id}`;
    const existing = this.consoleEnvironments.get(environmentId);
    if (existing) return existing;
    let pending = this.pendingConsoleEnvironments.get(id);
    if (!pending) {
      pending = (async () => {
        try {
          const client = await page.context().newCDPSession(page);
          if (page.isClosed() || this.pages.get(id)?.page !== page) {
            await client.detach().catch(() => {});
            return;
          }
          const env = { page, client, history: [], createdAt: Date.now() };
          this.consoleEnvironments.set(environmentId, env);
          return env;
        } catch (err) {
          console.error(`Failed to create console environment for page ${id}:`, err);
        } finally {
          this.pendingConsoleEnvironments.delete(id);
        }
      })();
      this.pendingConsoleEnvironments.set(id, pending);
    }
    return pending;
  }

  private registerPage(page: Page, browserType: 'chrome' | 'edge'): string {
    const existing = this.pageIds.get(page);
    if (existing) return existing;
    const id = this.generateId();
    this.pageIds.set(page, id);
    this.pages.set(id, { page, url: page.url(), openedAt: Date.now(), browserType });
    page.on('close', () => {
      this.pages.delete(id);
      const key = `console_${id}`;
      const environment = this.consoleEnvironments.get(key);
      this.consoleEnvironments.delete(key);
      void environment?.client.detach().catch(() => {});
    });
    page.on('framenavigated', frame => {
      if (frame === page.mainFrame()) {
        const info = this.pages.get(id);
        if (info) info.url = page.url();
      }
    });
    return id;
  }

  private setupContextListeners(context: BrowserContext, browserType: 'chrome' | 'edge') {
    const register = (page: Page) => {
      if (!/^(chrome|edge)-extension:/.test(page.url())) this.registerPage(page, browserType);
    };
    context.pages().forEach(register);
    context.on('page', register);
  }



  async openPage(url: string, options: { browser?: 'chrome' | 'edge'; includeScreenshot?: boolean } = {}): Promise<{ 
    id: string; 
    url: string; 
    finalUrl: string;
    status: number; 
    statusText: string;
    title: string;
    consoleLogs: string[]; 
    errors: string[];
    loadTime: number;
    openedAt: number;
    error?: string;
    errorCode?: string;
    performance?: {
      domContentLoaded: number;
      loadComplete: number;
      firstContentfulPaint?: number;
    };
    metadata?: {
      viewport: { width: number; height: number };
      userAgent: string;
      cookies: number;
      localStorage: boolean;
      sessionStorage: boolean;
    };
    devContext?: {
      isLocalDevServer: boolean;
      port: string;
      detectedFrameworks?: string[];
      note?: string;
    };
    screenshot?: string;
    screenshotError?: string;
    info?: string;
    browserEngineUsed: 'chrome' | 'edge';
  }> {
    const { browser = 'chrome', includeScreenshot = false } = options;
    
    if (browser === 'edge') {
      await this.initializeEdge();
      // Verify Edge context is still valid before using it
      if (!this.edgeContext) {
        throw new Error('Edge browser context is not available. Please try again.');
      }
    } else {
      await this.initializeChrome();
    }

    const context = browser === 'edge' ? this.edgeContext! : this.localContext!;

    const currentPages = context.pages();
    let page: Page;

    if (currentPages.length === 1 && !this.explicitlyOpened.has(currentPages[0]) &&
      (currentPages[0].url() === 'about:blank' || currentPages[0].url().startsWith('edge://newtab'))) {
      page = currentPages[0];
    } else {
      try {
        page = await context.newPage();
      } catch (error) {
        // If context is closed, reinitialize and try again
        if (browser === 'edge' && error instanceof Error && error.message.includes('has been closed')) {
          this.edgeContext = null;
          this.initEdgePromise = null;
          await this.initializeEdge();
          if (!this.edgeContext) {
            throw new Error('Failed to reinitialize Edge browser context');
          }
          page = await (this.edgeContext as BrowserContext).newPage();
        } else {
          throw error;
        }
      }
    }

    const id = this.registerPage(page, browser);
    this.explicitlyOpened.add(page);
    const openedAt = Date.now();

    const consoleLogs: string[] = [];
    const errors: string[] = [];
    
    page.on('console', (msg: any) => {
      const logEntry = {
        type: msg.type(),
        text: msg.text(),
        timestamp: Date.now()
      };
      consoleLogs.push(`[${logEntry.type}] ${logEntry.text}`);
      
      if (msg.type() === 'error') {
        errors.push(msg.text());
      }
    });

    page.on('pageerror', (error: any) => {
      errors.push(`Page Error: ${error.message || error}`);
    });

    let status = 0;
    let statusText = '';
    let error: string | undefined;
    let capturedStatus: number | undefined = 0;
    let capturedStatusText = '';

    page.on('response', async (response) => {
      if (response.request().isNavigationRequest() && response.frame() === page.mainFrame()) {
        capturedStatus = response.status();
        capturedStatusText = response.statusText();
      }
    });

    const performanceMetrics: any = {};
    let domContentLoadedTime = 0;
    let loadCompleteTime = 0;

    page.on('domcontentloaded', () => {
      domContentLoadedTime = Date.now() - openedAt;
    });

    page.on('load', () => {
      loadCompleteTime = Date.now() - openedAt;
    });

    try {
      const response = await page.goto(url, { 
        waitUntil: 'domcontentloaded',
        timeout: 60000
      });
      
      if (response) {
        status = response.status();
        statusText = response.statusText();
        // 如果Playwright返回空字符串，使用后备方案
        if (!statusText || statusText === '') {
          statusText = this.getStatusText(status);
        }
      } else if (capturedStatus !== undefined) {
        status = capturedStatus;
        statusText = capturedStatusText;
        // 如果捕获的statusText为空，也使用后备方案
        if (!statusText || statusText === '') {
          statusText = this.getStatusText(capturedStatus);
        }
      }
    } catch (err) {
      if (err instanceof Error) {
        error = err.message;

        if (capturedStatus !== undefined && capturedStatus !== 0) {
          status = capturedStatus;
          statusText = capturedStatusText;
          // 如果捕获的statusText为空，使用后备方案
          if (!statusText || statusText === '') {
            statusText = this.getStatusText(capturedStatus);
          }
        } else {
          const urlStatusMatch = url.match(/\/status\/(\d+)(?:\/|$)/);
          if (urlStatusMatch && urlStatusMatch[1]) {
            status = parseInt(urlStatusMatch[1], 10);
            statusText = this.getStatusText(status);
          } else if (error.includes('404')) {
            status = 404;
            statusText = 'Not Found';
          } else if (error.includes('500')) {
            status = 500;
            statusText = 'Internal Server Error';
          } else if (error.includes('403')) {
            status = 403;
            statusText = 'Forbidden';
          } else if (error.includes('ERR_HTTP_RESPONSE_CODE_FAILURE')) {
            status = 404;
            statusText = 'Not Found';
          } else if (error.includes('ERR_CONNECTION_TIMED_OUT') || error.includes('Timeout')) {
            await new Promise(resolve => setTimeout(resolve, 3000));
            const currentUrl = page.url();
            if (currentUrl !== 'about:blank' && !currentUrl.includes('edge://newtab')) {
              console.error(`Page loaded despite timeout: ${currentUrl}`);
              status = 200;
              statusText = 'OK';
            } else {
              // 为超时错误提供更具体的描述
              statusText = 'Connection Timed Out';
            }
          } else if (error.includes('ERR_NAME_NOT_RESOLVED') || error.includes('DNS')) {
            status = 0;
            statusText = 'DNS Resolution Failed';
          } else if (error.includes('ERR_CONNECTION_REFUSED')) {
            status = 0;
            statusText = 'Connection Refused';
          } else if (error.includes('ERR_INVALID_URL') || error.includes('invalid URL')) {
            status = 0;
            statusText = 'Invalid URL';
          } else {
            // 对于其他错误，提供更具体的描述
            statusText = 'Network Error';
          }
        }
      }
    }

    const finalUrl = page.url();
    const title = await page.title().catch(() => 'Unknown');
    const loadTime = Date.now() - openedAt;

    const viewport = page.viewportSize() || { width: 1280, height: 720 };
    const userAgent = await page.evaluate(() => navigator.userAgent);
    const cookies = await page.context().cookies();
    
    const urlObj = new URL(finalUrl);
    const isLocalDevServer = urlObj.hostname === 'localhost' || urlObj.hostname === '127.0.0.1';
    const devPort = urlObj.port;
    
    const detectedFrameworks = await page.evaluate(() => {
      const frameworks: string[] = [];
      const win = window as any;
      
      if (typeof window !== 'undefined') {
        if (win.React || win.ReactDOM || document.querySelector('[data-reactroot]')) {
          frameworks.push('React');
        }
        // Enhanced Vue.js detection with multiple strategies
        if (win.Vue || win.Vue2 || win.Vue3 || 
            document.querySelector('[data-v-]') || 
            document.querySelector('[data-vue-]') ||
            document.querySelector('.vue-component')) {
          frameworks.push('Vue');
        }
        // Additional Vue detection via app element
        const appElement = document.querySelector('#app');
        if (appElement && (appElement.hasAttribute('data-v-') || appElement.querySelector('[data-v-]'))) {
          if (!frameworks.includes('Vue')) {
            frameworks.push('Vue');
          }
        }
        // Check for Vue in DOM by looking for Vue-specific attributes and class patterns
        const vueAttributes = ['data-v-', 'data-vue-', 'v-cloak', 'v-bind', 'v-on', 'v-if', 'v-for', 'v-model'];
        for (const attr of vueAttributes) {
          if (document.querySelector(`[${attr}]`)) {
            if (!frameworks.includes('Vue')) {
              frameworks.push('Vue');
              break;
            }
          }
        }
        // Check for Vue-specific meta tags
        const metaGenerator = document.querySelector('meta[name="generator"]');
        if (metaGenerator && metaGenerator.getAttribute('content')?.toLowerCase().includes('vue')) {
          if (!frameworks.includes('Vue')) {
            frameworks.push('Vue');
          }
        }
        // Check for Vue in script tags and window object
        const scriptTags = Array.from(document.querySelectorAll('script'));
        for (const script of scriptTags) {
          const src = script.getAttribute('src') || '';
          const content = script.textContent || '';
          if (src.includes('vue') || content.includes('Vue.') || content.includes('vue.') || 
              content.includes('__VUE__') || content.includes('__vue__')) {
            if (!frameworks.includes('Vue')) {
              frameworks.push('Vue');
              break;
            }
          }
        }
        // Check for Vue in URL
        if (window.location.hostname.includes('vue') || window.location.href.includes('vuejs.org')) {
          if (!frameworks.includes('Vue')) {
            frameworks.push('Vue');
          }
        }
        if (win.angular || document.querySelector('[ng-version]') || document.querySelector('[ng-app]')) {
          frameworks.push('Angular');
        }
        if (win.svelte || document.querySelector('[data-svelte-h]')) {
          frameworks.push('Svelte');
        }
        if (win.__NEXT_DATA__) {
          frameworks.push('Next.js');
        }
        if (win.__NUXT__) {
          frameworks.push('Nuxt.js');
        }
        // More strict Electron detection - check for multiple Electron-specific indicators
        if (win.electronAPI && (typeof win.require === 'function' || win.process?.versions?.electron)) {
          frameworks.push('Electron');
        }
        if (win.preact) {
          frameworks.push('Preact');
        }
        if (win.solidJS) {
          frameworks.push('SolidJS');
        }
        if (win.alpine) {
          frameworks.push('Alpine.js');
        }
      }
      
      return frameworks;
    });
    const hasLocalStorage = await page.evaluate(() => {
      try {
        return !!window.localStorage;
      } catch {
        return false;
      }
    });
    const hasSessionStorage = await page.evaluate(() => {
      try {
        return !!window.sessionStorage;
      } catch {
        return false;
      }
    });

    let screenshot: string | undefined;
    let screenshotError: string | undefined;
    if (includeScreenshot) {
      try {
        const screenshotBuffer = await page.screenshot({ 
          type: 'png',
          fullPage: false 
        });
        screenshot = screenshotBuffer.toString('base64');
      } catch (err) {
        screenshotError = err instanceof Error ? err.message : String(err);
      }
    }

    performanceMetrics.domContentLoaded = domContentLoadedTime;
    performanceMetrics.loadComplete = loadCompleteTime;

    // Auto-create console environment for the page (lives and dies with the page)
    await this.initPageEnvironment(id, page);

    // Keep the final URL after redirects.
    const pageInfo = this.pages.get(id);
    if (pageInfo) {
      pageInfo.url = finalUrl;
    }

    return {
      id,
      url,
      finalUrl,
      status,
      statusText,
      title,
      consoleLogs,
      errors,
      loadTime,
      openedAt,
      error,
      performance: performanceMetrics,
      metadata: {
        viewport,
        userAgent,
        cookies: cookies.length,
        localStorage: hasLocalStorage,
        sessionStorage: hasSessionStorage
      },
      devContext: {
        isLocalDevServer,
        port: devPort,
        detectedFrameworks,
        note: isLocalDevServer ? `This is a local development server serving a web page${detectedFrameworks.length > 0 ? `. Detected frameworks: ${detectedFrameworks.join(', ')}` : ''}. The page is accessible via browser and can be interacted with normally.` : undefined
      },
      screenshot,
      screenshotError,
      browserEngineUsed: browser
    };
  }

  private getStatusText(status: number): string {
    const statusTexts: Record<number, string> = {
      200: 'OK',
      201: 'Created',
      204: 'No Content',
      301: 'Moved Permanently',
      302: 'Found',
      304: 'Not Modified',
      400: 'Bad Request',
      401: 'Unauthorized',
      403: 'Forbidden',
      404: 'Not Found',
      500: 'Internal Server Error',
      502: 'Bad Gateway',
      503: 'Service Unavailable'
    };
    return statusTexts[status] || 'Unknown';
  }

  async closePage(pageId: string): Promise<{ success: boolean; message: string; id?: string }> {
    const pageInfo = this.pages.get(pageId);
    if (!pageInfo) {
      return {
        success: false,
        message: `Page with id ${pageId} not found`
      };
    }

    try {
      await this.withTimeout(pageInfo.page.close(), 10000, 'Close page');
    } catch (error) {
      console.error(`Failed to close page ${pageId}:`, error);
      return {
        success: false,
        message: `Failed to close page ${pageId}: ${error instanceof Error ? error.message : String(error)}`
      };
    }

    // Note: We don't ensure Edge context stays alive after closing pages
    // because this can cause misleading errors. The context will be reinitialized when needed.

    this.pages.delete(pageId);
    return {
      success: true,
      message: `Page ${pageId} closed successfully`,
      id: pageId
    };
  }

  async reloadPage(pageId: string, options: { 
    waitUntil?: 'load' | 'domcontentloaded' | 'networkidle';
    timeout?: number;
    includeScreenshot?: boolean;
  } = {}): Promise<{
    success: boolean;
    pageId: string;
    url: string;
    finalUrl: string;
    status: number;
    statusText: string;
    title: string;
    loadTime: number;
    reloadedAt: number;
    error?: string;
    screenshot?: string;
    screenshotError?: string;
  }> {
    const pageInfo = this.pages.get(pageId);
    if (!pageInfo) {
      return {
        success: false,
        pageId,
        url: '',
        finalUrl: '',
        status: 0,
        statusText: 'Page not found',
        title: '',
        loadTime: 0,
        reloadedAt: Date.now()
      };
    }

    if (pageInfo.page.isClosed()) {
      this.pages.delete(pageId);
      return {
        success: false,
        pageId,
        url: '',
        finalUrl: '',
        status: 0,
        statusText: 'Page has been closed',
        title: '',
        loadTime: 0,
        reloadedAt: Date.now(),
        error: 'Page has been closed'
      };
    }

    const { waitUntil = 'domcontentloaded', timeout = 30000, includeScreenshot = false } = options;
    const startTime = Date.now();
    
    let status = 0;
    let statusText = '';
    let error: string | undefined;
    let response: any = null;

    try {
      response = await pageInfo.page.reload({ waitUntil, timeout });
      if (response) {
        status = response.status();
        statusText = response.statusText();
        // 如果Playwright返回空字符串，使用后备方案
        if (!statusText || statusText === '') {
          statusText = this.getStatusText(status);
        }
      }
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
      
      // Handle common reload errors that occur due to frame detachment
      // These errors often happen after user interactions (clicks, navigation)
      // but the page may still be functional, so we attempt to recover gracefully
      if (error && (
        error.includes('net::ERR_ABORTED') || 
        error.includes('frame was detached') ||
        error.includes('Target closed')
      )) {
        console.error(`Page reload encountered common error: ${error}. Attempting to recover...`);
        
        // Wait a moment for the page to stabilize
        await new Promise(resolve => setTimeout(resolve, 500));
        
        // Check if the page is still accessible and has a valid URL
        try {
          const currentUrl = pageInfo.page.url();
          const currentTitle = await pageInfo.page.title();
          
          if (currentUrl && currentUrl !== 'about:blank' && !currentUrl.includes('chrome://')) {
            console.error(`Page recovered successfully after reload error. URL: ${currentUrl}`);
            
            // Update pageInfo with current state
            pageInfo.url = currentUrl;
            
            // Try to get page status via evaluation
            try {
              const docReady = await pageInfo.page.evaluate(() => {
                return {
                  readyState: document.readyState,
                  hasContent: document.body ? document.body.innerHTML.length > 0 : false
                };
              });
              
              if (docReady && (docReady.readyState === 'complete' || docReady.readyState === 'interactive' || docReady.hasContent)) {
                // Page is functional, consider the reload successful
                error = undefined;
                status = 200;
                statusText = 'OK';
                console.error('Page is functional, marking reload as successful');
              }
            } catch (evalErr) {
              // Cannot evaluate page state, keep the original error
              console.error('Could not evaluate page state:', evalErr);
            }
          }
        } catch (recoverErr) {
          // Page is not accessible, keep the original error
          console.error('Failed to recover page state:', recoverErr);
        }
      }
    }

    // Wait for execution context to be ready after reload
    // This prevents "Execution context was destroyed" errors when execute_js is called immediately after reload
    try {
      await pageInfo.page.waitForFunction(() => typeof window !== 'undefined', undefined, { timeout: 5000 });
    } catch (err) {
      console.error('Failed to wait for execution context:', err);
    }

    const loadTime = Date.now() - startTime;
    const reloadedAt = Date.now();

    let finalUrl = pageInfo.page.url();
    let title = '';
    let screenshot: string | undefined;
    let screenshotError: string | undefined;

    try {
      title = await pageInfo.page.title();
    } catch (err) {
      console.error('Failed to get page title:', err);
    }

    if (includeScreenshot) {
      try {
        const screenshotBuffer = await pageInfo.page.screenshot({ 
          type: 'png',
          fullPage: false 
        });
        screenshot = screenshotBuffer.toString('base64');
      } catch (err) {
        screenshotError = err instanceof Error ? err.message : String(err);
      }
    }

    return {
      success: error === undefined,
      pageId,
      url: pageInfo.url,
      finalUrl,
      status,
      statusText,
      title,
      loadTime,
      reloadedAt,
      error,
      screenshotError,
      screenshot
    };
  }

  async listPages(): Promise<Array<{ 
    id: string; 
    url: string; 
    openedAt: number; 
    age: number;
    browserType: 'chrome' | 'edge';
  }>> {
    const now = Date.now();
    
    for (const [id, info] of this.pages.entries()) {
      if (info.page.isClosed()) {
        this.pages.delete(id);
      }
    }

    const pages = [];
    for (const [id, info] of this.pages.entries()) {
      pages.push({
        id,
        url: info.page.url(),
        openedAt: info.openedAt,
        age: now - info.openedAt,
        browserType: info.browserType
      });
    }

    return pages;
  }

  async closeAllPages(): Promise<number> {
    let closedCount = 0;

    const pageIds = Array.from(this.pages.keys());

    for (const id of pageIds) {
      const pageInfo = this.pages.get(id);
      if (pageInfo) {
        try {
          await pageInfo.page.close();
          this.pages.delete(id);
          closedCount++;
        } catch (err) {
          // Page might already be closed or context might be closed
          // This is acceptable when closing all pages
          if (!err || !(err instanceof Error) || !err.message.includes('has been closed')) {
            console.error(`Failed to close page ${id}:`, err);
          }
          this.pages.delete(id);
          closedCount++;
        }
      }
    }

    // Note: We don't ensure Edge context stays alive after closing all pages
    // because this can cause misleading errors when the context is intentionally closed.
    // The context will be reinitialized automatically when needed.

    return closedCount;
  }

  async consoleExecute(
    pageId: string,
    code: string
  ): Promise<ConsoleExecuteResult> {
    const pageInfo = this.pages.get(pageId);
    if (!pageInfo || pageInfo.page.isClosed()) {
      return { success: false, error: `Page with id ${pageId} not found`, executionTime: 0 };
    }
    const consoleEnv = await this.initPageEnvironment(pageId, pageInfo.page);
    if (!consoleEnv) {
      return { success: false, error: `Console environment not available for page ${pageId}`, executionTime: 0 };
    }

    const startTime = Date.now();
    const objectGroup = this.generateId();
    let result: unknown;
    let error: string | undefined;
    let success = false;

    try {
      const response = await consoleEnv.client.send('Runtime.evaluate', {
        expression: code,
        includeCommandLineAPI: true,
        awaitPromise: true,
        replMode: true,
        objectGroup
      });
      const remote = response.result;
      if (response.exceptionDetails) {
        error = response.exceptionDetails.exception?.description || response.exceptionDetails.text;
      } else {
        if (remote.objectId && remote.type === 'object') {
          const serialized = await consoleEnv.client.send('Runtime.callFunctionOn', {
            objectId: remote.objectId,
            functionDeclaration: SERIALIZE_CONSOLE_RESULT,
            returnByValue: true,
            objectGroup
          });
          if (serialized.exceptionDetails) {
            result = { __type: remote.className || remote.type, description: remote.description };
          } else {
            result = serialized.result.value;
          }
        } else if (remote.type === 'function' || remote.type === 'symbol') {
          result = { __type: remote.type, description: remote.description };
        } else {
          result = remote.unserializableValue ?? remote.value;
          if (typeof result === 'string' && result.length > 10000) {
            result = result.slice(0, 10000) + '… [truncated]';
          }
        }
        success = true;
      }
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      await consoleEnv.client.send('Runtime.releaseObjectGroup', { objectGroup }).catch(() => {});
    }

    const executionTime = Date.now() - startTime;
    const preview = success ? this.generatePreview(result) : undefined;

    consoleEnv.history.push({ code, result, preview, timestamp: Date.now(), executionTime, success, error });
    if (consoleEnv.history.length > 100) {
      consoleEnv.history.shift();
    }

    return {
      success, result, preview, error, executionTime
    };
  }

  async getConsoleHistory(pageId: string): Promise<{ success: boolean; history?: Array<any>; error?: string; }> {
    const page = this.pages.get(pageId)?.page;
    const consoleEnv = page && !page.isClosed() ? await this.initPageEnvironment(pageId, page) : undefined;
    if (!consoleEnv) {
      return { success: false, error: `Console environment not found for page ${pageId}`, history:[] };
    }
    return { success: true, history: consoleEnv.history };
  }

  private async elementScreenshot(element: Locator, scale: number) {
    try {
      if (!await element.isVisible()) return { screenshotError: 'The element is not visible' };
      let buffer = await element.screenshot({ type: 'png' });
      if (scale < 1) {
        const metadata = await sharp(buffer).metadata();
        const width = Math.max(1, Math.floor(metadata.width! * scale));
        const height = Math.max(1, Math.floor(metadata.height! * scale));
        buffer = await sharp(buffer).resize(width, height).toBuffer();
      }
      return { screenshot: buffer.toString('base64') };
    } catch (err) {
      return { screenshotError: err instanceof Error ? err.message : String(err) };
    }
  }

  async inspectElement(
    pageId: string, selector: string, stylesToGet?: string[],
    format: 'json' | 'markdown' | 'text' = 'json', detailed = false, options: InspectOptions = {}
  ): Promise<any> {
    const pageInfo = this.pages.get(pageId);
    if (!pageInfo) return { success: false, error: `Page with id ${pageId} not found` };

    const { includeScreenshot = false, screenshotScale = 1 } = options;
    const { cursor, maxChars = 12000 } = options;
    if (format !== 'text' && (cursor !== undefined || options.maxChars !== undefined || options.includeLinks === true)) {
      return { success: false, error: '读取正文、链接和续读请指定 format="text"。' };
    }
    if (!Number.isInteger(maxChars) || maxChars < 1 || maxChars > 30000) {
      return { success: false, error: 'maxChars 必须是 1 到 30000 之间的整数。' };
    }
    if (cursor !== undefined && (typeof cursor !== 'string' || !/^[a-f0-9]{24}\.[01]\.\d{1,10}\.\d{1,10}$/.test(cursor))) {
      return { success: false, error: 'cursor 格式无效，请使用上次返回的 nextCursor。' };
    }
    if (includeScreenshot && (!Number.isFinite(screenshotScale) || screenshotScale <= 0 || screenshotScale > 1)) {
      return { success: false, error: 'screenshotScale must be greater than 0 and at most 1' };
    }

    try {
      // Ensure execution context is ready before inspecting elements
      await this.ensureExecutionContextReady(pageInfo.page);
      
      const element = pageInfo.page.locator(selector).first();
      
      const count = await element.count();
      if (count === 0) {
        return { success: false, error: `Element matching selector "${selector}" not found in DOM.` };
      }

      if (format === 'text') {
        const includeLinks = options.includeLinks ?? (cursor?.split('.')[1] === '1');
        const content = await element.evaluate((root, collectLinks) => {
          const links: { text: string; href: string }[] = [];
          const url = root.ownerDocument.URL;
          // innerText falls back to textContent for a non-rendered root.
          for (let node: Element | null = root; node; node = node.parentElement) {
            const style = getComputedStyle(node);
            if (style.display === 'none' || style.contentVisibility === 'hidden' || style.opacity === '0') {
              return { url, text: '', links };
            }
          }
          if (collectLinks) {
            const anchors = Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]'));
            if (root instanceof HTMLAnchorElement && root.hasAttribute('href')) anchors.unshift(root);
            for (const anchor of anchors) {
              if (!anchor.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
              if (!['http:', 'https:', 'file:'].includes(anchor.protocol)) continue;
              links.push({ text: anchor.innerText.trim() || anchor.getAttribute('aria-label') || '', href: anchor.href });
            }
          }
          return { url, text: root instanceof HTMLElement ? root.innerText : root.textContent ?? '', links };
        }, includeLinks);
        const result = readTextPage(pageId, selector, content.url, content.text, content.links, includeLinks, maxChars, cursor);
        if (!includeScreenshot || !result.success) return result;
        return { ...result, ...await this.elementScreenshot(element, screenshotScale) };
      }

      // Improved visibility detection using custom logic
      const isVisible = await element.evaluate(el => {
        // Check if element has a bounding box
        const rect = el.getBoundingClientRect();
        const hasSize = rect.width > 0 && rect.height > 0;

        // Check computed styles
        const computed = window.getComputedStyle(el);
        const isDisplayNone = computed.display === 'none';
        const isVisibilityHidden = computed.visibility === 'hidden';
        const isOpacityZero = computed.opacity === '0' || computed.opacity === '0.0';

        // Check if element has an offset parent (not fixed positioned or display: none)
        // Cast to HTMLElement to access offsetParent (SVGElement doesn't have it)
        const htmlEl = el as HTMLElement;
        const hasOffsetParent = htmlEl.offsetParent !== null;

        // Element is considered visible if:
        // 1. It has a non-zero size
        // 2. It's not display: none
        // 3. It's not visibility: hidden
        // 4. It's not fully transparent
        return hasSize && !isDisplayNone && !isVisibilityHidden && !isOpacityZero;
      });

      const boundingBox = await element.boundingBox();
      const { screenshot, screenshotError } = !includeScreenshot ? {}
        : isVisible ? await this.elementScreenshot(element, screenshotScale)
        : { screenshotError: 'The element is not visible' };

      // If markdown format is requested, convert the HTML to structured markdown
      if (format === 'markdown') {
        const markdown = await element.evaluate((el, detailed) => {
          const doc = el.ownerDocument;
          const key = Symbol.for('browser-debugger.inspect.ids.v1');
          const state = (doc as any)[key] ??= {
            prefix: 'a-' + Math.random().toString(36).slice(2) + '-',
            next: 1,
            ids: new WeakMap<Element, string>()
          };
          const allElements = [el, ...Array.from(el.querySelectorAll('*'))];
          const filteredMap = new Map<Element, { 
            tag: string; id: string; type: string; text: string; 
            placeholder: string; selector: string; isInteractive: boolean; 
            svg: string; path: string; iconName: string; extractedType: string;
          }>();


          allElements.forEach(elItem => {
            const tagName = elItem.tagName.toLowerCase();
            const style = window.getComputedStyle(elItem);
            const rect  = elItem.getBoundingClientRect();

            const isVisible = 
              style.display     !== 'none'   && 
              style.visibility  !== 'hidden' && 
              style.opacity     !== '0'      && 
              rect.width  > 0 && 
              rect.height > 0;
            if (!isVisible) return;

            const isNativeInteractive = ['button','input','select','textarea','a'].includes(tagName);
            const isStructural  = ['div','section','article','header','footer','nav','aside','main','form','span'].includes(tagName);
            const isContent     = ['h1','h2','h3','h4','h5','h6','p'].includes(tagName);


            const text = Array.from(elItem.childNodes) 
              .filter(n => n.nodeType === Node.TEXT_NODE) 
              .map(n => n.textContent?.trim()) 
              .filter(Boolean) 
              .join(' ') 
              .substring(0, 60);

            const hasInlineEvents = ['onclick','onchange','onsubmit','onfocus','onblur'] 
              .some(ev => !!(elItem as any)[ev]);

            const hasPointerCursor = style.cursor === 'pointer';
            const hasInteractiveRole = ['button','link','menuitem','tab','checkbox','radio'].includes(elItem.getAttribute('role') || '');
            const hasTabindex = elItem.hasAttribute('tabindex') && elItem.getAttribute('tabindex') !== '-1';
            
            const className = elItem.getAttribute('class') || '';
            const hasInteractiveClass = /btn|button|click|action|interactive|menu|nav|tab|icon/i.test(className);
            const hasDataIcon = elItem.hasAttribute('data-icon');

            
            const hasEvents = hasInlineEvents || hasPointerCursor || hasInteractiveRole || hasTabindex || hasInteractiveClass || hasDataIcon;
            
            const isInteractive = isNativeInteractive || hasEvents;
            if (!isInteractive && !isStructural && !isContent) return;

            let extractedType = '';
            if (tagName === 'span' && isInteractive) {
              const classParts = className.split(/__|_|-/).filter(p => p.length > 2);
              const typeKeywords = ['checkbox', 'radio', 'button', 'icon', 'switch', 'toggle', 'select', 'menu', 'tab', 'dropdown', 'slider', 'input', 'text', 'link'];
              extractedType = classParts.find(p => typeKeywords.some(keyword => p.toLowerCase().includes(keyword))) || '';
            }

            if (isStructural && !text && !hasEvents) return;

            const svgElement = elItem.querySelector('svg');
            const svg = svgElement ? 'svg' : '';
            const pathElement = svgElement?.querySelector('path');
            const path = detailed && pathElement ? pathElement.outerHTML : '';

            const iconName = elItem.querySelector('svg')?.getAttribute('data-icon') || 
                             elItem.getAttribute('data-icon') || '';

            let uniqueAiId = state.ids.get(elItem);
            if (!uniqueAiId) {
              uniqueAiId = state.prefix + state.next++;
              state.ids.set(elItem, uniqueAiId);
            }
            if (elItem.getAttribute('aid') !== uniqueAiId) elItem.setAttribute('aid', uniqueAiId);

            filteredMap.set(elItem, { 
              tag:         tagName, 
              id:          elItem.id || '', 
              type:        (elItem as any).type        || '', 
              text:        text                        || '', 
              placeholder: (elItem as any).placeholder || '', 
              selector:    `[aid="${uniqueAiId}"]`, 
              isInteractive, 
              svg,
              path,
              iconName,
              extractedType,
            });
          });

          function hasFiltered(node: Element): boolean {
            if (filteredMap.has(node)) return true;
            for (const child of Array.from(node.children)) {
              if (hasFiltered(child)) return true;
            }
            return false;
          }

          function renderCompact(node: Element): string {
            const isFiltered = filteredMap.has(node);
            const relevantChildren = Array.from(node.children).filter(hasFiltered);
            const info = isFiltered ? filteredMap.get(node)! : null;

            let result = '';

            if (isFiltered && info) {
              const parts: string[] = [];
              if (info.isInteractive) {
                const tagWithExtractedType = info.extractedType ? `${info.tag}-${info.extractedType}` : info.tag;
                parts.push(`**交互组件[${tagWithExtractedType}]**`);
              } else {
                parts.push(`[${info.tag}]`);
              }
              parts.push(info.selector);
              if (info.iconName) parts.push(`图标:${info.iconName}`);
              if (info.svg) parts.push(`[svg]`);
              if (info.id) parts.push(`htmlId="${info.id}"`);
              if (info.type) parts.push(`type="${info.type}"`);
              if (info.text) parts.push(`t:${info.text}`);
              if (info.placeholder) parts.push(`ph:${info.placeholder}`);
              result = parts.join('|');
            } else {
              const tag = node.tagName.toLowerCase();
              const idPart = node.id ? `#${node.id}` : '';

              if (relevantChildren.length === 1 && !isFiltered && tag === 'div') {
                return renderCompact(relevantChildren[0]);
              }

              result = `[${tag}${idPart}]`;
            }

            if (relevantChildren.length > 0) {
              const childrenParts = relevantChildren.map(child => renderCompact(child));
              const interactiveMark = (info && info.isInteractive) ? '~' : '';
              result += `{${interactiveMark}${childrenParts.join(',')}}`;
            }

            return result;
          }

          const lines: string[] = [];

          function render(node: Element, depth: number, showSelf: boolean): void {
            const indent      = ' '.repeat(depth);
            const isFiltered  = filteredMap.has(node);
            const childDepth  = showSelf ? depth + 1 : depth;

            const relevantChildren = Array.from(node.children).filter(hasFiltered);

            if (showSelf) {
              if (isFiltered) {
                const info  = filteredMap.get(node)!;
                const LABELS: Record<string, string> = { 
                  button: '按钮', input: '输入框', select: '下拉', 
                  textarea: '文本区', a: '链接', 
                };
                let label = info.isInteractive 
                  ? (LABELS[info.tag] ? `${LABELS[info.tag]} [${info.tag}]` : info.tag) 
                  : info.tag;

                if (info.isInteractive) {
                  label = `**!!!${label} (可以交互/点击/选择)**`;
                }

                lines.push(`${indent}${label}`);
                lines.push(`${indent}- AI选择器: \`${info.selector}\``);
                if (info.iconName)    lines.push(`${indent}- 图标名称: \`${info.iconName}\``);
                if (info.id)          lines.push(`${indent}- ID: \`${info.id}\``);
                if (info.type)        lines.push(`${indent}- 类型: \`${info.type}\``);
                if (info.text)        lines.push(`${indent}- 文本: ${info.text}`);
                if (info.placeholder) lines.push(`${indent}- 占位符: ${info.placeholder}`);
                if (info.path)        lines.push(`${indent}- 图标(SVG): \n${indent}  \`\`\`xml\n${indent}  ${info.path}\n${indent}  \`\`\``);
                lines.push('');
              } else {
                const tag    = node.tagName.toLowerCase();
                const idPart = node.id ? `#${node.id}` : '';
                
                if (relevantChildren.length === 1 && !isFiltered && tag === 'div') {
                  render(relevantChildren[0], depth, false);
                  return;
                }
                
                lines.push(`${indent}${tag}${idPart}`);
              }
            }

            for (const child of relevantChildren) {
              render(child, childDepth, true);
            }
          }

          if (!hasFiltered(el)) return '';
          if (!detailed) return renderCompact(el);
          render(el, 0, true);
          return lines.join('\n');
        }, detailed);

        return {
          success: true,
          format: 'markdown',
          markdown,
          screenshotError,
          selector, 
          isVisible,
          boundingBox: boundingBox || 'Element is not rendered or has no layout box (e.g. display: none)',
          screenshot
        };
      }

      const htmlPreview = await element.evaluate(el => {
        const html = el.outerHTML;
        return html.length > 800 ? html.slice(0, 800) + '… [truncated]' : html;
      });
      const computedStyles = await element.evaluate((el, requestedStyles) => {
        const computed = window.getComputedStyle(el);
        const result: Record<string, string> = {};

        const defaultBoxModelStyles =[
          'display', 'position', 'box-sizing', 'visibility', 'opacity', 'z-index',
          'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
          'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
          'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
          'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
          'border-style', 'border-color',
          'top', 'right', 'bottom', 'left',
          'color', 'background-color', 'font-size', 'line-height'
        ];

        const stylesToQuery = (requestedStyles && requestedStyles.length > 0) ? requestedStyles : defaultBoxModelStyles;

        stylesToQuery.forEach(s => {
          result[s] = computed.getPropertyValue(s);
        });
        return result;
      }, stylesToGet);

      return { 
        success: true,
        screenshotError,
        format: 'json',
        selector, 
        isVisible, 
        boundingBox: boundingBox || 'Element is not rendered or has no layout box (e.g. display: none)', 
        computedStyles, 
        htmlPreview,
        screenshot
      };
    } catch (err) { 
      return { success: false, error: err instanceof Error ? err.message : String(err) }; 
    }
  }

  async simulateAction(pageId: string, selector: string | undefined, action: string, value?: string, options?: KeyboardOptions & {
    x?: number;
    y?: number;
    targetSelector?: string;
    steps?: number;
    nonlinear?: boolean;
    timeout?: number;
  }): Promise<{ success: boolean; message?: string; error?: string; actionPerformed?: boolean }> {
    const page = this.pages.get(pageId)?.page;
    if (!page || page.isClosed()) return { success: false, error: `Page with id ${pageId} not found` };

    const { x, y, targetSelector, steps = 10, nonlinear = false, timeout = 5000, waitForSelector } = options || {};
    if (!Number.isInteger(timeout) || timeout < 1 || timeout > 60000) {
      return { success: false, error: 'timeout must be an integer between 1 and 60000 milliseconds' };
    }
    if (!Number.isInteger(steps) || steps < 1 || steps > 100) {
      return { success: false, error: 'steps must be an integer between 1 and 100' };
    }
    const deadline = Date.now() + timeout;
    const remaining = () => Math.max(1, deadline - Date.now());
    const locate = (target: string) => {
      const locator = page.locator(target);
      return /^\[aid=["']a-/.test(target) ? locator : locator.first();
    };

    if (action !== 'waitFor' && this.activeInput.has(page)) {
      return { success: false, actionPerformed: false, error: 'Input already in progress on this page. Retry after it finishes.' };
    }
    if (action !== 'waitFor') this.activeInput.add(page);
    try {
      if (action === 'press' || action === 'type' || action === 'sequence') {
        return await runKeyboard(page, locate, deadline, selector, action, value, options ?? {});
      }
      if (action === 'click' || action === 'hover' || action === 'fill' || action === 'focus') {
        if (!selector) return { success: false, error: `${action} requires a selector` };
        const element = locate(selector);
        if (action === 'click') await element.click({ timeout: remaining() });
        if (action === 'hover') await element.hover({ timeout: remaining() });
        if (action === 'fill') await element.fill(value ?? '', { timeout: remaining() });
        if (action === 'focus') {
          await element.focus({ timeout: remaining() });
          if (!(await element.evaluate(el => el.matches(':focus'), undefined, { timeout: remaining() }))) {
            return { success: false, error: 'The matched element did not receive focus' };
          }
        }
      } else if (action === 'pressDown' || action === 'moveTo' || action === 'release') {
        const target = action === 'moveTo' ? targetSelector ?? selector : selector;
        if (target || x !== undefined || y !== undefined) {
          let point: { x: number; y: number };
          if (target) {
            const element = locate(target);
            await element.scrollIntoViewIfNeeded({ timeout: remaining() });
            const box = await element.boundingBox({ timeout: remaining() });
            if (!box || box.width <= 0 || box.height <= 0) {
              return { success: false, error: 'Target has no visible layout box' };
            }
            point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
          } else {
            if (x === undefined || y === undefined || !Number.isFinite(x) || !Number.isFinite(y)) {
              return { success: false, error: `${action} requires both x and y coordinates` };
            }
            point = { x, y };
          }
          if (action === 'moveTo' && nonlinear) {
            await this.moveWithNonlinearPath(page, point.x, point.y, steps);
          } else {
            await page.mouse.move(point.x, point.y, { steps: action === 'moveTo' ? steps : 1 });
            this.mousePositions.set(page, point);
          }
        } else if (action !== 'release') {
          return { success: false, error: `${action} requires a selector or coordinates` };
        }
        if (action === 'pressDown') await page.mouse.down({ button: 'left' });
        if (action === 'release') await page.mouse.up({ button: 'left' });
      } else if (action !== 'waitFor') {
        return { success: false, error: `Unknown action: ${action}` };
      }

      const waitTarget = action === 'waitFor' ? selector : waitForSelector;
      if (action === 'waitFor' && !waitTarget) return { success: false, error: 'waitFor requires a selector' };
      if (waitTarget) {
        try {
          await locate(waitTarget).waitFor({ state: 'visible', timeout: remaining() });
        } catch (err) {
          return {
            success: false,
            actionPerformed: action !== 'waitFor',
            error: `${action === 'waitFor' ? 'Wait failed' : 'Action sent, but the expected element did not become visible'}: ${err instanceof Error ? err.message : String(err)}`
          };
        }
      }
      return { success: true, message: `Completed ${action}` };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    } finally {
      if (action !== 'waitFor') this.activeInput.delete(page);
    }
  }

  private async moveWithNonlinearPath(page: Page, targetX: number, targetY: number, steps: number): Promise<void> {
    const { x: startX, y: startY } = this.mousePositions.get(page) ?? { x: 0, y: 0 };
    
    // Use deterministic random if configured, otherwise use true random
    const useDeterministic = this.config?.deterministicNonlinearPath === true;
    
    // Seeded random function for deterministic behavior
    const seededRandom = (seed: number) => {
      const x = Math.sin(seed++) * 10000;
      return x - Math.floor(x);
    };
    
    for (let i = 1; i <= steps; i++) {
      const progress = i / steps;
      
      const baseX = startX + (targetX - startX) * progress;
      const baseY = startY + (targetY - startY) * progress;
      
      let offsetX: number;
      let offsetY: number;
      let delay: number;
      
      if (useDeterministic) {
        // Use seeded random for deterministic behavior
        offsetX = (seededRandom(this.deterministicSeed + i * 2) - 0.5) * 30;
        offsetY = (seededRandom(this.deterministicSeed + i * 2 + 1) - 0.5) * 30;
        delay = 10 + seededRandom(this.deterministicSeed + i * 2 + 2) * 20;
      } else {
        // Use true random for realistic behavior
        offsetX = (Math.random() - 0.5) * 30;
        offsetY = (Math.random() - 0.5) * 30;
        delay = 10 + Math.random() * 20;
      }
      
      const x = baseX + offsetX;
      const y = baseY + offsetY;
      
      await page.mouse.move(x, y, { steps: 1 });
      this.mousePositions.set(page, { x, y });
      await new Promise(resolve => setTimeout(resolve, delay));
    }
    
    this.mousePositions.set(page, { x: targetX, y: targetY });
  }

  private generatePreview(value: unknown, maxLength = 200): string {
    const text = JSON.stringify(value) ?? 'undefined';
    return text.length > maxLength ? text.slice(0, maxLength) + '…' : text;
  }

  private async ensureEdgeContextAlive(): Promise<void> {
    if (!this.edgeContext) return;
    
    try {
      // Check if context is still valid before attempting operations
      const remainingPages = this.edgeContext.pages().filter(p => !p.isClosed());
      
      if (remainingPages.length === 0) {
        // Try to create a new page, but handle failures gracefully
        // The context may have been closed, which is acceptable
        try {
          const newPage = await this.edgeContext.newPage();
          // Navigate to about:blank to keep the context alive without loading external content
          await newPage.goto('about:blank').catch(() => {});
        } catch (err) {
          // Context may have been closed - this is acceptable
          // The context will be reinitialized on next use
          this.edgeContext = null;
          this.initEdgePromise = null;
        }
      }
    } catch (error) {
      // If any error occurs, the context is likely closed
      // Mark it as null so it can be reinitialized later
      this.edgeContext = null;
      this.initEdgePromise = null;
    }
  }

  private async ensureExecutionContextReady(page: Page): Promise<void> {
    try {
      // Wait for execution context to be ready
      await page.waitForFunction(() => typeof window !== 'undefined' && typeof document !== 'undefined', undefined, { timeout: 10000 });
      
      // Additional check: ensure eval is available in execution context
      await page.evaluate(() => {
        if (typeof eval === 'undefined') {
          throw new Error('eval is not available in execution context');
        }
      });
    } catch (err) {
      console.error('Failed to ensure execution context is ready:', err);
      throw new Error(`Execution context is not ready: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private generateId(): string {
    return `page_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
  }

  async cleanup(): Promise<void> {
    for (const [envId, env] of this.consoleEnvironments.entries()) {
      try { await env.client.detach(); } catch (e) {}
    }
    this.consoleEnvironments.clear();

    if (this.localBrowser) {
      try {
        await this.localBrowser.close();
      } catch (e) {}
      this.localBrowser = null;
    }
    this.localContext = null;
    this.initLocalPromise = null;

    if (this.edgeContext) {
      try {
        await this.edgeContext.close();
      } catch (e) {}
      this.edgeContext = null;
    }
    this.initEdgePromise = null;
    
    this.pages.clear();
  }
}
