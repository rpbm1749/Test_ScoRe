"""Rebuild the demo data from runs/ and open the replay in your browser.

    python demo/run_demo.py

Works offline. After new runs finish, run it again to include them.
"""

import subprocess
import sys
import webbrowser
from pathlib import Path

HERE = Path(__file__).resolve().parent
subprocess.run([sys.executable, str(HERE / "build_data.py"), *sys.argv[1:]], check=True)
page = HERE / "index.html"
print(f"opening {page}")
webbrowser.open(page.as_uri())
