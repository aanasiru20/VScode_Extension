import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

export function activate(context: vscode.ExtensionContext) {
    console.log('VibeCode extension is now active');

    let disposable = vscode.commands.registerCommand('vibecode.openChat', () => {
        ChatPanel.createOrShow(context.extensionUri);
    });
    context.subscriptions.push(disposable);

    context.subscriptions.push(
        vscode.commands.registerCommand('vibecode.openChatWithSelection', () => {
            const editor = vscode.window.activeTextEditor;
            const selection = editor?.selection;
            const selectedText = selection && !selection.isEmpty
                ? editor.document.getText(selection)
                : '';
            ChatPanel.createOrShow(context.extensionUri, selectedText);
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('vibecode.sendCodeContext', () => {
            const editor = vscode.window.activeTextEditor;
            if (!editor) {
                vscode.window.showWarningMessage('No active editor');
                return;
            }
            const selection = editor.selection;
            if (selection.isEmpty) {
                vscode.window.showWarningMessage('Select some code first');
                return;
            }
            const code = editor.document.getText(selection);
            if (ChatPanel.currentPanel) {
                ChatPanel.currentPanel.sendCode(code);
                vscode.window.showInformationMessage('Code sent to VibeCode chat');
            } else {
                ChatPanel.createOrShow(context.extensionUri, code);
            }
        })
    );
}

export function deactivate() {}

class ChatPanel {
    public static currentPanel: ChatPanel | undefined;
    private readonly _panel: vscode.WebviewPanel;
    private readonly _extensionUri: vscode.Uri;
    private _disposables: vscode.Disposable[] = [];

    private _lastSelectionRange: vscode.Range | undefined;
    private _lastDocumentUri: vscode.Uri | undefined;

    // Session logging
    private _sessionId: string;
    private _sessionFolder: string;
    private _sessionMessages: any[] = [];

    public static createOrShow(extensionUri: vscode.Uri, initialCode: string = '') {
        const column = vscode.window.activeTextEditor
            ? vscode.window.activeTextEditor.viewColumn
            : undefined;

        if (ChatPanel.currentPanel) {
            ChatPanel.currentPanel._panel.reveal(column);
            if (initialCode) {
                ChatPanel.currentPanel.sendCode(initialCode);
            }
            return;
        }

        const panel = vscode.window.createWebviewPanel(
            'vibecodeChat',
            'VibeCode',
            column || vscode.ViewColumn.Beside,
            {
                enableScripts: true,
                retainContextWhenHidden: true,
                localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')]
            }
        );

        ChatPanel.currentPanel = new ChatPanel(panel, extensionUri);
        if (initialCode) {
            setTimeout(() => ChatPanel.currentPanel?.sendCode(initialCode), 100);
        }
    }

    private constructor(panel: vscode.WebviewPanel, extensionUri: vscode.Uri) {
        this._panel = panel;
        this._extensionUri = extensionUri;

        // Session folder in user home
        this._sessionFolder = path.join(os.homedir(), '.vibecode-sessions');
        if (!fs.existsSync(this._sessionFolder)) {
            fs.mkdirSync(this._sessionFolder, { recursive: true });
        }
        this._sessionId = `session-${Date.now()}.json`;

        this._panel.onDidDispose(() => this.dispose(), null, this._disposables);
        this._panel.webview.html = this._getHtmlForWebview();
        this._setWebviewMessageListener();

        vscode.window.onDidChangeTextEditorSelection(e => {
            const editor = vscode.window.activeTextEditor;
            if (editor && ChatPanel.currentPanel === this) {
                const selection = editor.selection;
                const code = selection.isEmpty ? '' : editor.document.getText(selection);
                if (!selection.isEmpty) {
                    this._lastSelectionRange = selection;
                    this._lastDocumentUri = editor.document.uri;
                } else {
                    this._lastSelectionRange = undefined;
                    this._lastDocumentUri = undefined;
                }
                this.sendCode(code);
            }
        }, null, this._disposables);

        vscode.window.onDidChangeActiveTextEditor(e => {
            if (e && ChatPanel.currentPanel === this) {
                const selection = e.selection;
                const code = selection.isEmpty ? '' : e.document.getText(selection);
                if (!selection.isEmpty) {
                    this._lastSelectionRange = selection;
                    this._lastDocumentUri = e.document.uri;
                } else {
                    this._lastSelectionRange = undefined;
                    this._lastDocumentUri = undefined;
                }
                this.sendCode(code);
            }
        }, null, this._disposables);
    }

    public sendCode(code: string) {
        const editor = vscode.window.activeTextEditor;
        const fileName = editor ? `${path.basename(editor.document.fileName)}:${editor.selection.start.line + 1}` : '';
        if (editor && !editor.selection.isEmpty) {
            this._lastSelectionRange = editor.selection;
            this._lastDocumentUri = editor.document.uri;
        }
        this._panel.webview.postMessage({
            type: 'updateContext',
            code,
            file: fileName
        });
    }

    private dispose() {
        // Save session to disk
        this._saveSession();
        ChatPanel.currentPanel = undefined;
        this._panel.dispose();
        while (this._disposables.length) {
            const x = this._disposables.pop();
            if (x) x.dispose();
        }
    }

    private _saveSession() {
        if (this._sessionMessages.length === 0) return;
        const filePath = path.join(this._sessionFolder, this._sessionId);
        fs.writeFileSync(filePath, JSON.stringify(this._sessionMessages, null, 2), 'utf-8');
    }

    private _setWebviewMessageListener() {
        this._panel.webview.onDidReceiveMessage(
            async message => {
                switch (message.type) {
                    case 'prompt':
                        // Log user message
                        this._sessionMessages.push({ role: 'user', content: message.text, timestamp: Date.now() });
                        await this.getAIResponse(message.text, message.contextCode);
                        break;

                    case 'copyCode':
                        vscode.env.clipboard.writeText(message.code);
                        vscode.window.showInformationMessage('Code copied to clipboard');
                        break;

                    case 'applyCode': {
                        let targetEditor = vscode.window.activeTextEditor;
                        if (!targetEditor && this._lastDocumentUri) {
                            targetEditor = vscode.window.visibleTextEditors.find(
                                ed => ed.document.uri.toString() === this._lastDocumentUri!.toString()
                            );
                        }
                        if (!targetEditor && this._lastDocumentUri) {
                            const openDoc = vscode.workspace.textDocuments.find(
                                d => d.uri.toString() === this._lastDocumentUri!.toString()
                            );
                            if (openDoc) {
                                targetEditor = await vscode.window.showTextDocument(openDoc, { preserveFocus: true });
                            }
                        }
                        if (!targetEditor) {
                            vscode.window.showErrorMessage('The original file is not open. Please open it to apply the code.');
                            return;
                        }

                        let rangeToReplace: vscode.Range | undefined;
                        if (this._lastSelectionRange) {
                            rangeToReplace = targetEditor.document.validateRange(this._lastSelectionRange);
                            if (rangeToReplace.isEmpty) rangeToReplace = undefined;
                        }
                        if (!rangeToReplace) {
                            if (!targetEditor.selection.isEmpty) {
                                rangeToReplace = targetEditor.selection;
                            } else {
                                await targetEditor.edit(editBuilder => {
                                    editBuilder.insert(targetEditor.selection.active, message.code);
                                });
                                vscode.window.showInformationMessage('Code applied!');
                                break;
                            }
                        }
                        await targetEditor.edit(editBuilder => {
                            editBuilder.replace(rangeToReplace!, message.code);
                        });
                        vscode.window.showInformationMessage('Code applied!');
                        break;
                    }

                    case 'requestCode': {
                        const editor = vscode.window.activeTextEditor;
                        if (editor) {
                            const selection = editor.selection;
                            const code = selection.isEmpty ? '' : editor.document.getText(selection);
                            this.sendCode(code);
                        }
                        break;
                    }

                    case 'openSettings':
                        vscode.commands.executeCommand('workbench.action.openSettings', 'vibecode.apiKey');
                        break;

                    case 'newSession':
                        // Save current session and start a new one
                        this._saveSession();
                        this._sessionMessages = [];
                        this._sessionId = `session-${Date.now()}.json`;
                        this._panel.webview.postMessage({ type: 'clearChat' });
                        break;

                    case 'openSessionFolder':
                        vscode.env.openExternal(vscode.Uri.file(this._sessionFolder));
                        break;
                }
            },
            null,
            this._disposables
        );
    }

    private async getAIResponse(prompt: string, contextCode?: string) {
        const config = vscode.workspace.getConfiguration('vibecode');
        const apiKey = config.get<string>('apiKey');
        const provider = config.get<string>('aiProvider') || 'groq';
        const model = config.get<string>('model') || 'llama-3.1-8b-instant';

        let context = '';
        if (contextCode !== undefined && contextCode.trim() !== '') {
            context = contextCode;
        } else {
            const editor = vscode.window.activeTextEditor;
            context = editor && !editor.selection.isEmpty
                ? editor.document.getText(editor.selection)
                : '';
        }

        if (!apiKey || apiKey.trim() === '') {
            vscode.window.showWarningMessage(`VibeCode: Set your ${provider} API key first`);
            this._panel.webview.postMessage({
                type: 'response',
                content: `⚠️ Please add your ${provider} API key in Settings > Extensions > VibeCode > Api Key`
            });
            return;
        }

        // Streaming setup – we'll accumulate the full response for logging
        let fullResponse = '';
        this._panel.webview.postMessage({ type: 'streamStart' });

        try {
            let url = '';
            let headers: any = { 'Content-Type': 'application/json' };
            let body: any;

            switch (provider) {
                case 'groq':
                    url = 'https://api.groq.com/openai/v1/chat/completions';
                    headers['Authorization'] = `Bearer ${apiKey}`;
                    body = {
                        model,
                        messages: [
                            { role: 'system', content: 'You are VibeCode, a VSCode coding assistant. Return code in ``` blocks when relevant.' },
                            { role: 'user', content: `Code context:\n${context}\n\nRequest: ${prompt}` }
                        ],
                        temperature: 0.3,
                        max_tokens: 4096,
                        stream: true
                    };
                    break;
                case 'openrouter':
                    url = 'https://openrouter.ai/api/v1/chat/completions';
                    headers['Authorization'] = `Bearer ${apiKey}`;
                    headers['HTTP-Referer'] = 'https://vibecode.dev';
                    headers['X-Title'] = 'VibeCode VSCode Extension';
                    body = {
                        model,
                        messages: [
                            { role: 'system', content: 'You are VibeCode, a VSCode coding assistant. Return code in ``` blocks when relevant.' },
                            { role: 'user', content: `Code context:\n${context}\n\nRequest: ${prompt}` }
                        ],
                        temperature: 0.3,
                        max_tokens: 4096,
                        stream: true
                    };
                    break;
                case 'google':
                    // Google streaming is a bit different – for simplicity, keep non-streaming but increase tokens
                    url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
                    body = {
                        contents: [{
                            parts: [{
                                text: `System: You are VibeCode, a VSCode coding assistant.\n\nCode context:\n${context}\n\nRequest: ${prompt}`
                            }]
                        }],
                        generationConfig: {
                            temperature: 0.3,
                            maxOutputTokens: 4096
                        }
                    };
                    // Fallback to non-streaming for Google
                    const response = await fetch(url, {
                        method: 'POST',
                        headers,
                        body: JSON.stringify(body)
                    });
                    interface GoogleResponse {
                    candidates: {
                        content: {
                            parts: { text: string }[];
                        };
                    }[];
                    }
                    if (!response.ok) throw new Error(`HTTP ${response.status}`);
                    const data = await response.json() as any;
                    fullResponse = data.candidates[0].content.parts[0].text;
                    this._panel.webview.postMessage({ type: 'streamChunk', content: fullResponse });
                    this._panel.webview.postMessage({ type: 'streamEnd' });
                    // Log assistant response
                    this._sessionMessages.push({ role: 'assistant', content: fullResponse, timestamp: Date.now() });
                    return;
            }

            // Streaming fetch for Groq and OpenRouter
            const response = await fetch(url, {
                method: 'POST',
                headers,
                body: JSON.stringify(body)
            });

            if (!response.ok) {
                const errText = await response.text();
                throw new Error(`HTTP ${response.status}: ${errText}`);
            }

            const reader = response.body?.getReader();
            if (!reader) throw new Error('No response body');

            const decoder = new TextDecoder();
            let buffer = '';

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n');
                buffer = lines.pop() || '';

                for (const line of lines) {
                    const trimmed = line.trim();
                    if (!trimmed || !trimmed.startsWith('data: ')) continue;
                    const jsonStr = trimmed.slice(6);
                    if (jsonStr === '[DONE]') continue;
                    try {
                        const parsed = JSON.parse(jsonStr);
                        const delta = parsed.choices?.[0]?.delta?.content;
                        if (delta) {
                            fullResponse += delta;
                            this._panel.webview.postMessage({ type: 'streamChunk', content: delta });
                        }
                    } catch (e) {
                        // ignore malformed chunks
                    }
                }
            }

            this._panel.webview.postMessage({ type: 'streamEnd' });
            // Log assistant response
            this._sessionMessages.push({ role: 'assistant', content: fullResponse, timestamp: Date.now() });

        } catch (error: any) {
            let msg = 'Request failed';
            if (error.message?.includes('ENOTFOUND') || error.message?.includes('EAI_AGAIN')) {
                msg = 'No internet connection. Check your network.';
            } else if (error.message?.includes('401')) {
                msg = `Invalid ${provider} API key`;
            } else if (error.message?.includes('429')) {
                msg = 'Rate limit hit. Try again in a few seconds.';
            } else if (error.message) {
                msg = error.message;
            }
            vscode.window.showErrorMessage(`VibeCode: ${msg}`);
            this._panel.webview.postMessage({ type: 'streamError', error: msg });
        }
    }

    private _getHtmlForWebview() {
        const htmlPath = path.join(this._extensionUri.fsPath, 'media', 'chat.html');
        try {
            let html = fs.readFileSync(htmlPath, 'utf8');
            const nonce = this._getNonce();
            html = html.replace(
                /<meta http-equiv="Content-Security-Policy".*?>/,
                `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${this._panel.webview.cspSource} 'unsafe-inline'; script-src ${this._panel.webview.cspSource} 'nonce-${nonce}';">`
            );
            html = html.replace(/nonce=".*?"/g, `nonce="${nonce}"`);
            return html;
        } catch (err) {
            vscode.window.showErrorMessage('VibeCode: chat.html not found in media folder');
            return '<html><body>Error: chat.html missing</body></html>';
        }
    }

    private _getNonce() {
        let text = '';
        const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
        for (let i = 0; i < 32; i++) {
            text += possible.charAt(Math.floor(Math.random() * possible.length));
        }
        return text;
    }
}