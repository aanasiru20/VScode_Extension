"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.activate = activate;
exports.deactivate = deactivate;
const vscode = __importStar(require("vscode"));
const child_process_1 = require("child_process");
const path = __importStar(require("path"));
let mcpProcess;
function activate(context) {
    console.log('VibeCode MCP activated');
    // Command to open chat panel
    let disposable = vscode.commands.registerCommand('vibecode.openChat', () => {
        const panel = vscode.window.createWebviewPanel('vibecodeChat', 'VibeCode Chat', vscode.ViewColumn.Beside, { enableScripts: true });
        panel.webview.html = getWebviewContent();
        // Handle messages from webview
        panel.webview.onDidReceiveMessage(message => {
            if (message.command === 'sendPrompt') {
                vscode.window.showInformationMessage(`Prompt: ${message.text}`);
                // TODO: Send to OpenRouter + MCP server here
            }
        });
    });
    context.subscriptions.push(disposable);
    // Spawn MCP server on activate
    startMCPServer(context);
}
function startMCPServer(context) {
    const serverPath = path.join(context.extensionPath, 'mcp-server', 'server.py');
    mcpProcess = (0, child_process_1.spawn)('python', [serverPath], {
        stdio: ['pipe', 'pipe', 'pipe']
    });
    mcpProcess.stdout?.on('data', (data) => {
        console.log(`MCP: ${data}`);
    });
    mcpProcess.stderr?.on('data', (data) => {
        console.error(`MCP Error: ${data}`);
    });
    mcpProcess.on('close', (code) => {
        console.log(`MCP server exited with code ${code}`);
    });
}
function getWebviewContent() {
    return `<!DOCTYPE html>
    <html>
    <body>
        <h3>VibeCode Chat</h3>
        <input id="prompt" placeholder="Make me a todo app..." style="width: 100%" />
        <button onclick="sendPrompt()">Send</button>
        <div id="output"></div>
       
        <script>
            const vscode = acquireVsCodeApi();
            function sendPrompt() {
                const text = document.getElementById('prompt').value;
                vscode.postMessage({ command: 'sendPrompt', text });
                document.getElementById('output').innerText = 'Thinking...';
            }
        </script>
    </body>
    </html>`;
}
function deactivate() {
    mcpProcess?.kill();
}
//# sourceMappingURL=extension.js.map