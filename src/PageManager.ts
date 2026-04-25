// PageManager.ts
import { Page, Browser, BrowserContext, CDPSession } from 'playwright';
import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import sharp from 'sharp';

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

export class PageManager {
  private pages: Map<string, PageInfo> = new Map();
  private consoleEnvironments: Map<string, ConsoleEnvironment> = new Map();
  
  // Dual Engines
  private localBrowser: Browser | null = null;
  private localContext: BrowserContext | null = null;
  private edgeContext: BrowserContext | null = null;
  
  private config: AppConfig | null = null;
  private currentMousePos = { x: 0, y: 0 };
  private deterministicSeed = 12345;
  
  // Performance limits for object serialization
  private readonly MAX_OBJECT_PROPERTIES = 1000;
  private readonly MAX_ARRAY_LENGTH = 100;
  private readonly MAX_STRING_LENGTH = 10000;
  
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

  private normalizeUrl(url: string): string {
    try {
      const parsed = new URL(url);
      // Remove trailing slash
      let pathname = parsed.pathname;
      if (pathname.endsWith('/') && pathname.length > 1) {
        pathname = pathname.slice(0, -1);
      }
      parsed.pathname = pathname;
      return parsed.toString();
    } catch (e) {
      // If URL parsing fails, return as-is
      return url;
    }
  }

  private async withTimeout<T>(promise: Promise<T>, timeoutMs: number, operation: string): Promise<T> {
    const timeoutPromise = new Promise<T>((_, reject) => {
      setTimeout(() => reject(new Error(`${operation} timeout after ${timeoutMs}ms`)), timeoutMs);
    });
    return Promise.race([promise, timeoutPromise]);
  }

  private async fixExtensionKeys(extensionDir: string): Promise<void> {
    const manifestPath = path.join(extensionDir, 'manifest.json');
    
    try {
      const manifestContent = await fs.readFile(manifestPath, 'utf-8');
      const manifest = JSON.parse(manifestContent);
      
      if (!manifest.key) {
        manifest.key = this.generateStaticKey(extensionDir);
        await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');
        console.log(`Fixed extension key: ${path.basename(extensionDir)}`);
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
      
      this.setupContextListeners(this.localContext, 'chrome');
    })();
    await this.initLocalPromise;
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
            console.log(`Loaded ${allResolvedPaths.length} extensions from ${this.config.extensionsDir}`);
          } catch (e) {
            console.error("Failed to scan extensions directory:", e);
          }
        }

        if (this.config.extensionPaths.length > 0) {
          allResolvedPaths.push(...this.config.extensionPaths);
        }

        const clearSessionFiles = async () => {
          const sessionsDir = path.join(this.config!.userDataDir, 'Default', 'Sessions');
          try {
            const files: string[] = await fs.readdir(sessionsDir);
            console.log(`Found ${files.length} session files to clear`);
            for (const file of files) {
              const filePath = path.join(sessionsDir, file);
              await fs.unlink(filePath);
              console.log(`Deleted: ${file}`);
            }
            console.log('Cleared session files');
          } catch (e) {
            console.log('No session files to clear or error:', (e as Error).message);
          }
        };

        await clearSessionFiles();

        const args: string[] = [
          '--disable-blink-features=AutomationControlled',
          '--no-first-run',
          '--no-default-browser-check',
          '--disable-session-crashed-bubble',
          '--disable-infobars',
          '--restore-last-session=false',
          '--no-session-restore',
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
          console.log('User data directory created successfully');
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
        
        const closeOnboardingPage = async () => {
          await new Promise(resolve => setTimeout(resolve, 2000));
          for (const page of this.edgeContext!.pages()) {
            if (page.url().includes('immersivetranslate.com') && page.url().includes('onboarding')) {
              await page.close().catch(()=>{});
            }
          }
        };
        closeOnboardingPage();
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
    await this.initEdgePromise;
  }

  private async initPageEnvironment(id: string, page: Page) {
    try {
      const environmentId = `console_${id}`;
      if (!this.consoleEnvironments.has(environmentId)) {
        const client = await page.context().newCDPSession(page);
        this.consoleEnvironments.set(environmentId, {
          page: page,
          client,
          history: [],
          createdAt: Date.now()
        });
      }
    } catch (err) {
      console.error(`Failed to create console environment for page ${id}:`, err);
    }
  }

  private setupContextListeners(context: BrowserContext, browserType: 'chrome' | 'edge') {
    const registerPage = (page: Page) => {
      const url = page.url();
      if (url.startsWith('chrome-extension://') || url.startsWith('edge-extension://')) return;

      // Check if this page is already registered (by openPage)
      const alreadyExists = Array.from(this.pages.entries()).find(([_, info]) => info.page === page);
      if (alreadyExists) {
        // Page already exists, don't re-register
        return;
      }

      // Only register if not already managed by openPage
      const id = this.generateId();
      this.pages.set(id, { page, url, openedAt: Date.now(), browserType });

      // Auto-create console environment for the page (lives and dies with the page)
      this.initPageEnvironment(id, page);

      page.on('close', () => {
        this.pages.delete(id);
        // Clean up console environment to prevent memory leak
        this.consoleEnvironments.delete(`console_${id}`);
      });

      page.on('framenavigated', (frame) => {
        if (frame === page.mainFrame()) {
          const info = this.pages.get(id);
          if (info) info.url = page.url();
        }
      });
    };

    context.pages().forEach(registerPage);

    context.on('page', (page) => {
      // Delay registration slightly to avoid conflicts with openPage
      // This gives openPage time to register the page first
      setTimeout(() => {
        registerPage(page);
        if (browserType === 'edge' && (page.url().includes('onboarding') || page.url().includes('welcome'))) {
          setTimeout(() => page.close().catch(()=>{}), 500);
        }
      }, 50);
    });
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

    if (currentPages.length === 1 && (currentPages[0].url() === 'about:blank' || currentPages[0].url().includes('edge://newtab'))) {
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

    const existingId = Array.from(this.pages.entries()).find(([_, info]) => info.page === page)?.[0];
    if (existingId) {
      this.pages.delete(existingId);
    }

    const id = this.generateId();
    const openedAt = Date.now();

    // Register the page immediately with our ID to prevent listener conflicts
    this.pages.set(id, { page, url: '', openedAt, browserType: browser });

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
      if (response.url() === url || response.url().startsWith(new URL(url).origin)) {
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
              console.log(`Page loaded despite timeout: ${currentUrl}`);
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
    if (includeScreenshot) {
      try {
        const screenshotBuffer = await page.screenshot({ 
          type: 'png',
          fullPage: false 
        });
        screenshot = screenshotBuffer.toString('base64');
      } catch (err) {
        console.error('Failed to take screenshot:', err);
      }
    }

    performanceMetrics.domContentLoaded = domContentLoadedTime;
    performanceMetrics.loadComplete = loadCompleteTime;

    // Auto-create console environment for the page (lives and dies with the page)
    await this.initPageEnvironment(id, page);

    // Update the page URL in our registered entry FIRST, before checking for duplicates
    const pageInfo = this.pages.get(id);
    if (pageInfo) {
      pageInfo.url = finalUrl;
    }

    // Now check for duplicate URLs (including the current page we just added)
    // Use normalized URLs for comparison to handle trailing slashes and other variations
    const normalizedFinalUrl = this.normalizeUrl(finalUrl);
    const existingSameUrlCount = Array.from(this.pages.entries()).filter(([pageId, p]) =>
      this.normalizeUrl(p.url) === normalizedFinalUrl
    ).length;

    let finalError = error;
    let errorCode: string | undefined;
    if (existingSameUrlCount >= 2) {
      finalError = `Duplicate URL detected: You have opened >= ${existingSameUrlCount} pages with the same URL. Please use refresh_page instead or close redundant pages.`;
      errorCode = 'DUPLICATE_URL';
    }

    let finalInfo = undefined;
    if (this.pages.size >= 5) {
      finalInfo = "除非你必要的需要所有的页面，否则请关闭不必要的页面";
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
      error: finalError,
      errorCode,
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
      info: finalInfo,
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
        console.log(`Page reload encountered common error: ${error}. Attempting to recover...`);
        
        // Wait a moment for the page to stabilize
        await new Promise(resolve => setTimeout(resolve, 500));
        
        // Check if the page is still accessible and has a valid URL
        try {
          const currentUrl = pageInfo.page.url();
          const currentTitle = await pageInfo.page.title();
          
          if (currentUrl && currentUrl !== 'about:blank' && !currentUrl.includes('chrome://')) {
            console.log(`Page recovered successfully after reload error. URL: ${currentUrl}`);
            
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
                console.log('Page is functional, marking reload as successful');
              }
            } catch (evalErr) {
              // Cannot evaluate page state, keep the original error
              console.log('Could not evaluate page state:', evalErr);
            }
          }
        } catch (recoverErr) {
          // Page is not accessible, keep the original error
          console.log('Failed to recover page state:', recoverErr);
        }
      }
    }

    // Wait for execution context to be ready after reload
    // This prevents "Execution context was destroyed" errors when execute_js is called immediately after reload
    try {
      await pageInfo.page.waitForFunction(() => typeof window !== 'undefined', { timeout: 5000 });
    } catch (err) {
      console.error('Failed to wait for execution context:', err);
    }

    const loadTime = Date.now() - startTime;
    const reloadedAt = Date.now();

    let finalUrl = pageInfo.page.url();
    let title = '';
    let screenshot: string | undefined;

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
        console.error('Failed to take screenshot:', err);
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
    const environmentId = `console_${pageId}`;

    const consoleEnv = this.consoleEnvironments.get(environmentId);
    if (!consoleEnv) {
      return { success: false, error: `Console environment not found for page ${pageId}`, executionTime: 0 };
    }

    const pageInfo = this.pages.get(pageId);
    if (!pageInfo) {
      return { success: false, error: `Page with id ${pageId} not found`, executionTime: 0 };
    }
    const startTime = Date.now();
    let result: any;
    let error: string | undefined;
    let success = false;

    try {
      // Step 1: First, get the object type without serialization
      const typeCheckResponse = await consoleEnv.client.send('Runtime.evaluate', {
        expression: code,
        includeCommandLineAPI: true,
        returnByValue: false,
        awaitPromise: true,
        replMode: true  // 修改为true，支持完整的JavaScript语法
      });

      // 如果返回的是对象引用，需要获取其类型和值
      let typeInfo = 'object';
      if (!typeCheckResponse.exceptionDetails && typeCheckResponse.result) {
        // 对于基本类型，直接获取值
        if (typeCheckResponse.result.type !== 'object' && typeCheckResponse.result.type !== 'function') {
          const valueResponse = await consoleEnv.client.send('Runtime.evaluate', {
            expression: code,
            includeCommandLineAPI: true,
            returnByValue: true,
            awaitPromise: true,
            replMode: true
          });
          if (!valueResponse.exceptionDetails) {
            typeInfo = typeof valueResponse.result.value !== 'object' || valueResponse.result.value === null
              ? typeof valueResponse.result.value
              : Object.prototype.toString.call(valueResponse.result.value);
          }
        } else {
          // 对于对象类型，获取其类型信息
          typeInfo = Object.prototype.toString.call(typeCheckResponse.result.subtype || typeCheckResponse.result.type);
          if (typeInfo === '[object Undefined]') {
            // 如果无法获取类型信息，使用备用方法
            const typeExpression = `typeof ${code} !== 'object' || ${code} === null ? typeof ${code} : (Object.prototype.toString.call(${code}))`;
            const backupTypeResponse = await consoleEnv.client.send('Runtime.evaluate', {
              expression: typeExpression,
              includeCommandLineAPI: true,
              returnByValue: true,
              awaitPromise: true,
              replMode: true
            });
            if (!backupTypeResponse.exceptionDetails) {
              typeInfo = backupTypeResponse.result.value;
            }
          }
        }
      }

      // Step 2: Handle special object types (Map, Set, Date, etc.)
      if (typeInfo === '[object Map]') {
        const mapResponse = await consoleEnv.client.send('Runtime.evaluate', {
          expression: `(() => { const m = ${code}; return { __type: 'Map', size: m.size, entries: Array.from(m.entries()).slice(0, 10) }; })()`,
          includeCommandLineAPI: true,
          returnByValue: true,
          awaitPromise: true,
          replMode: false
        });

        if (!mapResponse.exceptionDetails) {
          success = true;
          result = mapResponse.result.value;
        } else {
          throw new Error(mapResponse.exceptionDetails.exception?.description || mapResponse.exceptionDetails.text);
        }
      } else if (typeInfo === '[object Set]') {
        const setResponse = await consoleEnv.client.send('Runtime.evaluate', {
          expression: `(() => { const s = ${code}; return { __type: 'Set', size: s.size, entries: Array.from(s.values()).slice(0, 10) }; })()`,
          includeCommandLineAPI: true,
          returnByValue: true,
          awaitPromise: true,
          replMode: false
        });

        if (!setResponse.exceptionDetails) {
          success = true;
          result = setResponse.result.value;
        } else {
          throw new Error(setResponse.exceptionDetails.exception?.description || setResponse.exceptionDetails.text);
        }
      } else if (typeInfo === '[object Date]') {
        const dateResponse = await consoleEnv.client.send('Runtime.evaluate', {
          expression: `(() => { const d = ${code}; return { __type: 'Date', isoString: d.toISOString(), timestamp: d.getTime() }; })()`,
          includeCommandLineAPI: true,
          returnByValue: true,
          awaitPromise: true,
          replMode: false
        });

        if (!dateResponse.exceptionDetails) {
          success = true;
          result = dateResponse.result.value;
        } else {
          throw new Error(dateResponse.exceptionDetails.exception?.description || dateResponse.exceptionDetails.text);
        }
      } else if (typeof typeInfo === 'string' && typeInfo.startsWith('[object') && typeInfo !== '[object Object]') {
        // Handle other special objects (RegExp, Error, Function, DOM elements, etc.) - exclude plain objects
        const specialResponse = await consoleEnv.client.send('Runtime.evaluate', {
          expression: `(() => { const obj = ${code}; if (obj instanceof RegExp) return { __type: 'RegExp', source: obj.source, flags: obj.flags }; else if (obj instanceof Error) return { __type: 'Error', name: obj.name, message: obj.message }; else if (typeof obj === 'function') return { __type: 'Function', signature: obj.toString() }; else if (obj && typeof obj === 'object' && obj.constructor && obj.constructor.name && obj.constructor.name.includes('Element')) { return { __type: 'DOMElement', tagName: obj.tagName, id: obj.id, className: obj.className, childElementCount: obj.childElementCount }; } else return { __type: 'Object', constructor: obj.constructor ? obj.constructor.name : 'Object' }; })()`,
          includeCommandLineAPI: true,
          returnByValue: true,
          awaitPromise: true,
          replMode: true
        });

        if (!specialResponse.exceptionDetails) {
          success = true;
          result = specialResponse.result.value;
        } else {
          throw new Error(specialResponse.exceptionDetails.exception?.description || specialResponse.exceptionDetails.text);
        }
      } else {
        // Step 3: For regular objects and primitives, try returnByValue with size limits
        const response = await consoleEnv.client.send('Runtime.evaluate', {
          expression: `(() => { const r = ${code}; if (typeof r === 'object' && r !== null && !Array.isArray(r)) { const keys = Object.keys(r); if (keys.length > ${this.MAX_OBJECT_PROPERTIES}) { const limited = {}; keys.slice(0, ${this.MAX_OBJECT_PROPERTIES}).forEach(k => limited[k] = r[k]); return limited; } } return r; })()`,
          includeCommandLineAPI: true,
          returnByValue: true,
          awaitPromise: true,
          replMode: true  // 修改为true以支持完整语法
        });

        if (response.exceptionDetails) {
          throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
        }

        success = true;
        result = response.result.value;

        // Apply array length limit if result is an array
        if (Array.isArray(result) && result.length > this.MAX_ARRAY_LENGTH) {
          result = result.slice(0, this.MAX_ARRAY_LENGTH);
        }

        // Apply string length limit if result is a string
        if (typeof result === 'string' && result.length > this.MAX_STRING_LENGTH) {
          result = result.substring(0, this.MAX_STRING_LENGTH) + '... [truncated]';
        }

        // 对于数组类型，添加info字段提供访问提示
        if (Array.isArray(result)) {
          // 确保result有info字段
          if (typeof (result as any).info === 'undefined') {
            (result as any).info = `这是一个包含${result.length}个元素的数组，请使用 result[0] 等方式访问具体元素`;
          }
        }
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      
      // Handle circular reference errors specifically
      if (errorMessage.includes('circular reference') || 
          errorMessage.includes('circular') || 
          errorMessage.includes('Object graph is too complex') || 
          errorMessage.includes('Object reference chain is too long') ||
          errorMessage.includes('Object reference chain') ||
          errorMessage.includes('too long') ||
          errorMessage.includes('Object contains circular references')) {
        // Try to get the object description without returning by value
        try {
          const descriptionResponse = await consoleEnv.client.send('Runtime.evaluate', {
            expression: `(() => { try { return ${code} } catch(e) { return e.message; } })()`,
            includeCommandLineAPI: true,
            returnByValue: false,
            awaitPromise: true,
            replMode: false
          });
          
          if (!descriptionResponse.exceptionDetails) {
            success = true;
            // For circular references, return a placeholder object
            result = { 
              __circular__: true, 
              message: 'Object contains circular references and cannot be fully serialized',
              type: descriptionResponse.result?.type || 'object'
            };
          } else {
            // Even if we get an exception, we know this is a circular reference
            // So we still treat it as success with a friendly message
            success = true;
            result = { 
              __circular__: true, 
              message: 'Object contains circular references and cannot be fully serialized',
              type: 'object'
            };
          }
        } catch (circularErr) {
          // If even the fallback fails, we still treat it as success with a friendly message
          success = true;
          result = { 
            __circular__: true, 
            message: 'Object contains circular references and cannot be fully serialized',
            type: 'object'
          };
        }
      } else if (errorMessage.includes('Object couldn\'t be returned by value')) {
        // Handle special case where returnByValue fails for Symbol and other special types
        try {
          const descriptionResponse = await consoleEnv.client.send('Runtime.evaluate', {
            expression: code,
            includeCommandLineAPI: true,
            returnByValue: false,
            awaitPromise: true,
            replMode: false
          });

          if (!descriptionResponse.exceptionDetails && descriptionResponse.result) {
            success = true;
            // Extract description from the result object
            if (descriptionResponse.result.type === 'symbol') {
              result = `Symbol(${descriptionResponse.result.description || ''})`;
            } else if (descriptionResponse.result.description) {
              result = descriptionResponse.result.description;
            } else {
              result = `[${descriptionResponse.result.type}]`;
            }
          } else {
            success = false;
            error = `Cannot return Symbol or special object by value. Try wrapping your expression in parentheses or using String(expression).`;
          }
        } catch (descErr) {
          // If that also fails, try a simpler approach using String()
          try {
            const stringResponse = await consoleEnv.client.send('Runtime.evaluate', {
              expression: `String(${code})`,
              includeCommandLineAPI: true,
              returnByValue: true,
              awaitPromise: true,
              replMode: false
            });

            if (!stringResponse.exceptionDetails && stringResponse.result) {
              success = true;
              result = stringResponse.result.value;
            } else {
              success = false;
              error = `Cannot return Symbol or special object by value. Try wrapping your expression in parentheses or using String(expression).`;
            }
          } catch (stringErr) {
            success = false;
            error = `Cannot return Symbol or special object by value. Try wrapping your expression in parentheses or using String(expression).`;
          }
        }
      } else {
        success = false;
        error = errorMessage;
      }
    }

    const executionTime = Date.now() - startTime;
    let preview = success ? this.generatePreview(result) : undefined;
    
    // Handle circular reference preview
    if (success && result && typeof result === 'object' && result.__circular__) {
      const circularPreview = `<Circular Reference> - ${result.message}`;
      preview = circularPreview;
    }

    consoleEnv.history.push({ code, result, preview, timestamp: Date.now(), executionTime, success, error });
    if (consoleEnv.history.length > 100) {
      consoleEnv.history.shift();
    }

    return {
      success, result, preview, error, executionTime
    };
  }

  async getConsoleHistory(pageId: string): Promise<{ success: boolean; history?: Array<any>; error?: string; }> {
    const consoleEnv = this.consoleEnvironments.get(`console_${pageId}`);
    if (!consoleEnv) {
      return { success: false, error: `Console environment not found for page ${pageId}`, history:[] };
    }
    return { success: true, history: consoleEnv.history };
  }

  async inspectElement(pageId: string, selector: string, stylesToGet?: string[], format: 'json' | 'markdown' = 'json', detailed: boolean = false, options: { includeScreenshot?: boolean; screenshotScale?: number } = {}): Promise<any> {
    const pageInfo = this.pages.get(pageId);
    if (!pageInfo) return { success: false, error: `Page with id ${pageId} not found` };

    const { includeScreenshot = false, screenshotScale = 1 } = options;

    try {
      // Ensure execution context is ready before inspecting elements
      await this.ensureExecutionContextReady(pageInfo.page);
      
      const element = pageInfo.page.locator(selector).first();
      
      const count = await element.count();
      if (count === 0) {
        return { success: false, error: `Element matching selector "${selector}" not found in DOM.` };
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
      const html = await element.evaluate(el => el.outerHTML);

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

      // Take screenshot of the selected element if requested
      let screenshot: string | undefined;
      if (includeScreenshot && isVisible) {
        try {
          let screenshotBuffer = await element.screenshot({ 
            type: 'png'
          });

          // Apply scaling if needed (scale < 1 to reduce resolution)
          if (screenshotScale < 1) {
            const metadata = await sharp(screenshotBuffer).metadata();
            const newWidth = Math.floor(metadata.width! * screenshotScale);
            const newHeight = Math.floor(metadata.height! * screenshotScale);
            screenshotBuffer = await sharp(screenshotBuffer)
              .resize(newWidth, newHeight)
              .toBuffer();
          }

          screenshot = screenshotBuffer.toString('base64');
        } catch (err) {
          console.error('Failed to take screenshot:', err);
        }
      }

      // If markdown format is requested, convert the HTML to structured markdown
      if (format === 'markdown') {
        const markdown = await element.evaluate((el, detailed) => {
          const html = el.outerHTML;

          const allElements = Array.from(document.querySelectorAll('*'));
          const filteredMap = new Map<Element, { 
            tag: string; id: string; type: string; text: string; 
            placeholder: string; selector: string; isInteractive: boolean; 
            svg: string; path: string; iconName: string; extractedType: string;
          }>();
          let aiIdCounter = 1;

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

            if (!isNativeInteractive && !isStructural && !isContent) return;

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
            
            const className = elItem.className || '';
            const hasInteractiveClass = /btn|button|click|action|interactive|menu|nav|tab|icon/i.test(className);
            const hasDataIcon = elItem.hasAttribute('data-icon');
            const hasDataProps = Array.from(elItem.attributes).some(attr => attr.name.startsWith('data-'));
            
            const hasEvents = hasInlineEvents || hasPointerCursor || hasInteractiveRole || hasTabindex || hasInteractiveClass || hasDataIcon;
            
            const isInteractive = isNativeInteractive || hasEvents;

            let extractedType = '';
            if (tagName === 'span' && isInteractive) {
              const classParts = className.split(/__|_|-/).filter(p => p.length > 2);
              const typeKeywords = ['checkbox', 'radio', 'button', 'icon', 'switch', 'toggle', 'select', 'menu', 'tab', 'dropdown', 'slider', 'input', 'text', 'link'];
              extractedType = classParts.find(p => typeKeywords.some(keyword => p.toLowerCase().includes(keyword))) || '';
            }

            if (isStructural && !text && !hasEvents) return;

            const svgElement = elItem.querySelector('svg');
            const svg = svgElement ? svgElement.outerHTML : '';
            const pathElement = svgElement?.querySelector('path');
            const path = pathElement ? pathElement.outerHTML : '';

            const iconName = elItem.querySelector('svg')?.getAttribute('data-icon') || 
                             elItem.getAttribute('data-icon') || '';

            const uniqueAiId = `a${aiIdCounter++}`;
            elItem.setAttribute('aid', uniqueAiId);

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

          let structureMarkdown: string;
          
          if (!detailed) {
            const compactParts: string[] = [];
            for (const child of Array.from(document.body.children)) {
              if (hasFiltered(child)) {
                const result = renderCompact(child);
                if (result) compactParts.push(result);
              }
            }
            structureMarkdown = compactParts.join('\n');
          } else {
            for (const child of Array.from(document.body.children)) {
              if (hasFiltered(child)) render(child, 0, true);
            }
            structureMarkdown = lines.join('\n');
          }

          const fullMarkdown = 
            `## 页面结构\n\n${structureMarkdown}\n\n` + 
            `### 完整HTML\n\`\`\`html\n${html}\n\`\`\`\n`;

          return { fullMarkdown, shortMarkdown: structureMarkdown };
        }, detailed);

        const rootDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
        const markdownFilePath = path.join(rootDir, 'page_structure.md');
        await fs.writeFile(markdownFilePath, markdown.fullMarkdown, 'utf-8');

        return { 
          success: true, 
          format: 'markdown',
          markdown: markdown.shortMarkdown,
          markdownFilePath,
          selector, 
          isVisible,
          boundingBox: boundingBox || 'Element is not rendered or has no layout box (e.g. display: none)',
          screenshot
        };
      }

      return { 
        success: true, 
        format: 'json',
        selector, 
        isVisible, 
        boundingBox: boundingBox || 'Element is not rendered or has no layout box (e.g. display: none)', 
        computedStyles, 
        htmlPreview: html.length > 800 ? html.substring(0, 800) + '...\n<!-- truncated -->' : html,
        screenshot
      };
    } catch (err) { 
      return { success: false, error: err instanceof Error ? err.message : String(err) }; 
    }
  }

  async simulateAction(pageId: string, selector: string, action: string, value?: string, options?: {
    x?: number;
    y?: number;
    targetSelector?: string;
    steps?: number;
    nonlinear?: boolean;
    timeout?: number;  // 添加自定义超时时间参数
  }): Promise<any> {
    const pageInfo = this.pages.get(pageId);
    if (!pageInfo) return { success: false, error: `Page with id ${pageId} not found` };

    const { x, y, targetSelector, steps = 10, nonlinear = false, timeout = 5000 } = options || {};

    try {
      // Ensure execution context is ready before performing actions
      await this.ensureExecutionContextReady(pageInfo.page);
      
      switch (action) {
        case 'click':
          if (!selector) return { success: false, error: 'click action requires a selector parameter' };
          const clickElement = pageInfo.page.locator(selector).first();
          const clickCount = await clickElement.count();
          if (clickCount === 0) return { success: false, error: `Element matching selector "${selector}" not found in DOM.` };
          
          // Check if element has a valid bounding box
          const boundingBox = await clickElement.boundingBox();
          const hasValidBoundingBox = boundingBox && boundingBox.width > 0 && boundingBox.height > 0;
          
          if (hasValidBoundingBox) {
            // Element has valid bounding box, use normal click with force
            await clickElement.evaluate(el => {
              el.style.visibility = 'visible';
              el.style.opacity = '1';
              el.style.display = el.style.display === 'none' ? '' : el.style.display;
            });
            await clickElement.click({ timeout, force: true });
          } else {
            // Element has no valid bounding box (width or height is 0), use JavaScript to trigger click
            await clickElement.evaluate(el => {
              el.style.visibility = 'visible';
              el.style.opacity = '1';
              el.style.display = el.style.display === 'none' ? '' : el.style.display;
              
              // Trigger click event using JavaScript
              const event = new MouseEvent('click', {
                view: window,
                bubbles: true,
                cancelable: true
              });
              el.dispatchEvent(event);
            });
          }
          return { success: true, message: `Successfully clicked element matching selector "${selector}"` };

        case 'hover':
          if (!selector) return { success: false, error: 'hover action requires a selector parameter' };
          const hoverElement = pageInfo.page.locator(selector).first();
          const hoverCount = await hoverElement.count();
          if (hoverCount === 0) return { success: false, error: `Element matching selector "${selector}" not found in DOM.` };
          await hoverElement.hover({ timeout });
          return { success: true, message: `Successfully hovered over element matching selector "${selector}"` };

        case 'fill':
          if (!selector) return { success: false, error: 'fill action requires a selector parameter' };
          const fillElement = pageInfo.page.locator(selector).first();
          const fillCount = await fillElement.count();
          if (fillCount === 0) return { success: false, error: `Element matching selector "${selector}" not found in DOM.` };
          // Force element to be visible before filling
          await fillElement.evaluate(el => {
            el.style.visibility = 'visible';
            el.style.opacity = '1';
            el.style.display = el.style.display === 'none' ? '' : el.style.display;
          });
          await fillElement.fill(value || '', { timeout, force: true });
          return { success: true, message: `Successfully filled element matching selector "${selector}" with value "${value}"` };

        case 'focus':
          if (!selector) return { success: false, error: 'focus action requires a selector parameter' };
          const focusElement = pageInfo.page.locator(selector).first();
          const focusCount = await focusElement.count();
          if (focusCount === 0) return { success: false, error: `Element matching selector "${selector}" not found in DOM.` };
          await focusElement.focus({ timeout });
          return { success: true, message: `Successfully focused on element matching selector "${selector}"` };

        case 'pressDown':
          if (selector) {
            const element = pageInfo.page.locator(selector).first();
            const count = await element.count();
            if (count === 0) return { success: false, error: `Element matching selector "${selector}" not found in DOM.` };
            const position = await element.boundingBox();
            if (position) {
              const centerX = position.x + position.width / 2;
              const centerY = position.y + position.height / 2;
              await pageInfo.page.mouse.move(centerX, centerY);
              this.currentMousePos = { x: centerX, y: centerY };
            }
          } else if (x !== undefined && y !== undefined) {
            await pageInfo.page.mouse.move(x, y);
            this.currentMousePos = { x, y };
          } else {
            return { success: false, error: 'pressDown requires either selector or x/y coordinates' };
          }
          await pageInfo.page.mouse.down({ button: 'left' });
          return { success: true, message: 'Successfully pressed mouse down' };

        case 'release':
          await pageInfo.page.mouse.up({ button: 'left' });
          return { success: true, message: 'Successfully released mouse button' };

        case 'moveTo':
          if (targetSelector) {
            const targetElement = pageInfo.page.locator(targetSelector).first();
            const targetCount = await targetElement.count();
            if (targetCount === 0) {
              return { success: false, error: `Target element matching selector "${targetSelector}" not found in DOM.` };
            }
            const targetBox = await targetElement.boundingBox();
            if (targetBox) {
              const targetX = targetBox.x + targetBox.width / 2;
              const targetY = targetBox.y + targetBox.height / 2;
              if (nonlinear) {
                await this.moveWithNonlinearPath(pageInfo.page, targetX, targetY, steps);
              } else {
                await pageInfo.page.mouse.move(targetX, targetY, { steps });
                this.currentMousePos = { x: targetX, y: targetY };
              }
            }
          } else if (x !== undefined && y !== undefined) {
            if (nonlinear) {
              await this.moveWithNonlinearPath(pageInfo.page, x, y, steps);
            } else {
              await pageInfo.page.mouse.move(x, y, { steps });
              this.currentMousePos = { x, y };
            }
          } else {
            return { success: false, error: 'moveTo requires either x/y coordinates or targetSelector' };
          }
          return { success: true, message: 'Successfully moved mouse to target position' };

        default:
          return { success: false, error: `Unknown action: ${action}` };
      }

      return { success: true, message: `Successfully performed native '${action}' on ${selector}` };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  private async moveWithNonlinearPath(page: Page, targetX: number, targetY: number, steps: number): Promise<void> {
    const startX = this.currentMousePos.x;
    const startY = this.currentMousePos.y;
    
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
      this.currentMousePos = { x, y };
      await new Promise(resolve => setTimeout(resolve, delay));
    }
    
    this.currentMousePos = { x: targetX, y: targetY };
  }

  private generatePreview(value: any, maxLength: number = 200): string {
    if (value === null) return 'null';
    if (value === undefined) return 'undefined';
    
    const type = typeof value;
    switch (type) {
      case 'symbol':
        return `Symbol(${value.description || ''})`;
      case 'string':
        return value.length > maxLength ? `"${value.substring(0, maxLength)}..."` : `"${value}"`;
      case 'number':
      case 'boolean':
        return value.toString();
      case 'bigint':
        return value.toString() + 'n';
      case 'object':
        if (Array.isArray(value)) {
          return `Array(${value.length})[${value.slice(0, 3).map(item => this.generatePreview(item, 30)).join(', ')}${value.length > 3 ? '...' : ''}]`;
        } else if (value.__type) {
          // Handle special types with custom serialization
          switch (value.__type) {
            case 'Map':
              const mapEntries = value.entries ? value.entries.map(([k, v]: [any, any]) => `${k} => ${this.generatePreview(v, 20)}`).join(', ') : '';
              return `Map(${value.size}){${mapEntries}${value.entries && value.entries.length >= 10 ? '...' : ''}}`;
            case 'Date':
              return `Date ${value.isoString}`;
            case 'Set':
              const setEntries = value.entries ? value.entries.map((v: any) => this.generatePreview(v, 20)).join(', ') : '';
              return `Set(${value.size})[${setEntries}${value.entries && value.entries.length >= 10 ? '...' : ''}]`;
            case 'RegExp':
              return `RegExp ${value.source} (${value.flags})`;
            case 'Error':
              return `${value.name}: ${value.message}`;
            default:
              return `[${value.__type}]`;
          }
        } else {
          // 处理函数类型
          if (value.__type === 'Function') {
            return value.signature || 'function() { ... }';
          }
          // 处理DOM元素类型
          if (value.__type === 'DOMElement') {
            return `<${value.tagName.toLowerCase()}${value.id ? '#' + value.id : ''}${value.className ? '.' + value.className.split(' ').join('.') : ''}> (${value.childElementCount} children)`;
          }
          const keys = Object.keys(value).slice(0, 3);
          const preview = keys.map(key => `${key}: ${this.generatePreview(value[key], 30)}`).join(', ');
          return `{${preview}${keys.length < Object.keys(value).length ? '...' : ''}}`;
        }
      case 'function':
        return value.toString().substring(0, maxLength);
      default:
        return String(value).substring(0, maxLength);
    }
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
      await page.waitForFunction(() => typeof window !== 'undefined' && typeof document !== 'undefined', { timeout: 10000 });
      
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
        const allPages = this.edgeContext.pages();
        for (const page of allPages) {
          try {
            await page.close();
          } catch (e) {}
        }
        await this.edgeContext.close();
      } catch (e) {}
      this.edgeContext = null;
    }
    this.initEdgePromise = null;
    
    this.pages.clear();
  }
}
