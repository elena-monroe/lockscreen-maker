#!/bin/bash
# Double-click to start, reachable from your iPhone on the same Wi-Fi.
cd "$(dirname "$0")"
python3 server.py --lan
