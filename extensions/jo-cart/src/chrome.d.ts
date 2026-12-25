// 이 확장 프로그램이 쓰는 chrome API만 적은 최소 선언(@types/chrome 을 들이지 않으려고).
declare namespace chrome {
  namespace runtime {
    const id: string;
    interface MessageSender { id?: string; url?: string; origin?: string; tab?: tabs.Tab }
    function sendMessage(message: unknown): Promise<any>;
    function getURL(path: string): string;
    function getManifest(): { version: string };
    function getPlatformInfo(): Promise<unknown>;
    function openOptionsPage(): Promise<void>;
    const onMessage: { addListener(fn: (message: any, sender: MessageSender, sendResponse: (response?: unknown) => void) => boolean | void): void };
    const onInstalled: { addListener(fn: (details: { reason: string }) => void): void };
    const onStartup: { addListener(fn: () => void): void };
  }
  namespace storage {
    interface Area { get(keys?: string | string[] | null): Promise<Record<string, any>>; set(items: Record<string, unknown>): Promise<void> }
    const local: Area;
    const onChanged: { addListener(fn: (changes: Record<string, { newValue?: any; oldValue?: any }>, area: string) => void): void };
  }
  namespace tabs {
    interface Tab { id?: number; url?: string; status?: string; windowId: number }
    function create(props: { url: string; active?: boolean }): Promise<Tab>;
    function get(tabId: number): Promise<Tab>;
    function update(tabId: number, props: { url?: string; active?: boolean }): Promise<Tab>;
    function remove(tabId: number): Promise<void>;
    function sendMessage(tabId: number, message: unknown): Promise<any>;
    const onUpdated: { addListener(fn: (tabId: number, change: { status?: string }, tab: Tab) => void): void };
    const onRemoved: { addListener(fn: (tabId: number) => void): void };
  }
  namespace windows {
    function update(windowId: number, props: { focused?: boolean }): Promise<unknown>;
    function create(props: { url: string; type?: "popup" | "normal"; width?: number; height?: number; focused?: boolean }): Promise<{ id?: number }>;
    function remove(windowId: number): Promise<void>;
    const onRemoved: { addListener(fn: (windowId: number) => void): void };
  }
  namespace action { function setBadgeText(details: { text: string }): Promise<void>; function setBadgeBackgroundColor(details: { color: string }): Promise<void> }
}
