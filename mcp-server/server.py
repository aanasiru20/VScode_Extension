# mcp-server/server.py
import os
import subprocess
from mcp.server.fastmcp import FastMCP
mcp = FastMCP("VibeCodeServer")
# Set a root dir so AI can't access your whole PC. Change this.
ROOT_DIR = os.getcwd()
def safe_path(path: str) -> str:
    """Prevent AI from escaping your project folder"""
    full_path = os.path.abspath(os.path.join(ROOT_DIR, path))
    if not full_path.startswith(ROOT_DIR):
        raise ValueError("Access denied: outside project root")
    return full_path
@mcp.tool()
def read_file(path: str) -> str:
    """Read contents of a file. Use for understanding code."""
    try:
        with open(safe_path(path), 'r', encoding='utf-8') as f:
            return f.read()
    except Exception as e:
        return f"Error: {str(e)}"
@mcp.tool()
def write_file(path: str, content: str) -> str:
    """Create new file or overwrite existing file with content."""
    try:
        full_path = safe_path(path)
        os.makedirs(os.path.dirname(full_path), exist_ok=True)
        with open(full_path, 'w', encoding='utf-8') as f:
            f.write(content)
        return f"File written: {path}"
    except Exception as e:
        return f"Error: {str(e)}"
@mcp.tool()
def edit_file(path: str, old_str: str, new_str: str) -> str:
    """Replace old_str with new_str in file. This is what Aider uses."""
    try:
        full_path = safe_path(path)
        with open(full_path, 'r', encoding='utf-8') as f:
            content = f.read()
       
        if old_str not in content:
            return f"Error: '{old_str}' not found in file"
       
        new_content = content.replace(old_str, new_str, 1)
        with open(full_path, 'w', encoding='utf-8') as f:
            f.write(new_content)
        return f"File edited: {path}"
    except Exception as e:
        return f"Error: {str(e)}"
@mcp.tool()
def list_directory(path: str = ".") -> str:
    """List files and folders. Use to understand project structure."""
    try:
        full_path = safe_path(path)
        items = os.listdir(full_path)
        return "\n".join(items)
    except Exception as e:
        return f"Error: {str(e)}"
@mcp.tool()
def run_command(cmd: str) -> str:
    """Run terminal command like 'npm install' or 'python app.py'. Returns output."""
    try:
        result = subprocess.run(
            cmd,
            shell=True,
            capture_output=True,
            text=True,
            timeout=30,
            cwd=ROOT_DIR
        )
        output = result.stdout + result.stderr
        return output if output else "Command ran with no output"
    except Exception as e:
        return f"Error: {str(e)}"
if __name__ == "__main__":
    mcp.run()