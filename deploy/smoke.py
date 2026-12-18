"""只读部署检查。只输出路径和状态，不记录响应正文、账号或主机配置。"""

import argparse
import json
import time
from urllib.error import URLError
from urllib.request import urlopen


def probe(base_url: str | None = None):
    front = base_url or "http://127.0.0.1:3000"
    api = base_url or "http://127.0.0.1:8000"
    for path in ("/", "/api/v1/health", "/api/v1/ready", "/api/v1/catalog"):
        origin = front if path == "/" else api
        with urlopen(origin.rstrip("/") + path, timeout=60) as response:
            if response.status != 200:
                raise ValueError(path)
            if path == "/":
                if "花咲浓Official" not in response.read().decode():
                    raise ValueError("站点不匹配")
            else:
                data = json.load(response)
                if path.endswith("/health") and data.get("status") != "ok":
                    raise ValueError(path)
                if path.endswith("/ready") and data.get("status") != "ready":
                    raise ValueError(path)
                if path.endswith("/catalog") and not isinstance(
                    data.get("songs"), list
                ):
                    raise ValueError(path)
            print(path, response.status)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("base_url", nargs="?", help="站点地址，省略时分别检查本机前端和 API")
    parser.add_argument("--attempts", type=int, default=1)
    options = parser.parse_args()
    for attempt in range(options.attempts):
        try:
            probe(options.base_url)
            break
        except (URLError, TimeoutError, ValueError, AttributeError) as error:
            print("probe failed", type(error).__name__)
            if attempt + 1 == options.attempts:
                raise SystemExit(1) from None
            time.sleep(3)
    else:
        parser.error("--attempts must be positive")
