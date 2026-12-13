# ExamPractice

一个面向局域网和 Tailscale 的题库与刷题网站。后端使用 FastAPI、SQLite；页面支持电脑和手机。图片在服务器容器内通过 Tesseract 本地识别日语和英语，只有识别出的文字会发送给配置的 OpenAI 兼容接口。

## Windows 启动

1. 安装并启动 Docker Desktop，确认 Docker 引擎已就绪。
2. 在 PowerShell 进入项目目录，运行：

   ```powershell
   .\scripts\start.ps1
   ```

   首次运行会生成本地 `.env`、一次性 root 初始密码，并构建、启动应用。请把显示的密码保存在安全的位置。后续启动同一命令不会重置密码。
3. 浏览器打开 `http://localhost:8080`。同一局域网的设备可用运行 Docker 的电脑 IP 和 `:8080` 访问。
4. 首次登录 root 后，到「管理」设置 OpenAI 兼容 API 地址、模型和 API Key；Key 会使用本机 `.env` 中生成的密钥加密后存入 SQLite。

应用数据和数据库保存在项目下的 `data/`，不会随容器重建而删除。不要提交 `.env`、数据库或导入文件。

## Tailscale 远程访问

在运行应用的 Windows 电脑和远程设备上安装并登录同一 Tailscale 网络，然后用主机的 Tailscale IP 访问 `http://<Tailscale-IP>:8080`。Docker Compose 将服务绑定到所有网卡。只在可信的局域网或 Tailscale 网络中开放此端口；不建议直接映射到公网。

如果 Windows 防火墙阻止其他设备访问，请允许 Docker Desktop 在专用网络上接收入站连接，或由管理员添加 TCP 8080 入站规则。

## 批量图片导入

- 支持 JPG、PNG、WebP、BMP；一次最多 50 张，每张最大 20 MB。
- OCR 在 Docker 容器中使用 `jpn+eng` 本地语言包，不会把原图发送给 AI。
- 导入页显示识别进度和每张图的文字，可编辑、合并跨页内容，再选择需要生成的题目。
- AI 请求只发送 OCR 文字，按页面边界分组，超长内容会继续分段；每组限制长度以降低请求超限风险。
- OCR 完成后临时图片会删除，识别文字保存在本机 SQLite 供校正和分批发送；不再需要时，可在导入页清理整条识别记录。请检查代码、选项和 AI 答案，必要时修正。

## 常用命令

```powershell
# 查看日志
docker compose logs -f app

# 停止应用（数据保留）
docker compose down

# 更新镜像并重新启动
docker compose up --build -d
```

如果当前 Windows 账户无法连接 Docker Desktop 引擎，使用管理员 PowerShell 将当前账户加入 `docker-users` 本地组，然后注销并重新登录 Windows：

```powershell
net localgroup docker-users "$env:USERDOMAIN\$env:USERNAME" /add
```

## 备份

停止容器或使用 SQLite 在线备份后，备份 `data/` 与 `.env`。加密的 API Key 依赖 `.env` 中的 `API_KEY_ENCRYPTION_KEY`；丢失该密钥后无法解密数据库里的 Key。
# Local-first browser edition

The new independent browser-only edition lives in [`frontend-local/`](frontend-local/README.md) and is developed on the `codex/local-first-browser` branch. It does not replace the Docker/FastAPI application above. To run it through Docker Desktop on the LAN:

The published site is [https://zerovector2026.github.io/ExamPractice/](https://zerovector2026.github.io/ExamPractice/).

```sh
docker compose -f compose.local.yaml up --build -d
```

Then open `http://<host-LAN-IP>:8081`. Each browser keeps its own IndexedDB data; export/import JSON to move a bank between devices.

The original server edition also supports exporting a bank JSON from its bank detail page. In the local edition, choose **恢复备份** and select that file; question types, answers, explanations, and review statistics are converted for browser storage.
