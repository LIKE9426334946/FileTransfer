# FileTransfer

一个面向个人 Ubuntu 服务器的简单文件传输网页。当前版本先提供最小可运行功能，后续可以继续扩展。

## 当前功能

- 一次选择或拖入多个文件上传
- 查看服务器中的文件名称、大小和修改时间
- 下载文件
- 一键复制可直接执行的 `wget` 下载命令
- 删除文件
- 一键清空服务器中所有已上传的文件
- PNG、JPG、JPEG、GIF、WebP、BMP、AVIF 图片在线预览
- UTF-8 TXT 文件在线打开、修改和保存（单个文件最大 5 MB）
- 适配手机和电脑屏幕
- 单个文件最大 100 MB，每次最多 20 个文件

> 当前版本没有登录和权限系统。任何能够访问公网 `16002` 端口的人都可以上传、下载和删除文件。

## 端口与目录

| 项目 | 配置 |
| --- | --- |
| 项目部署目录 | `/opt/FileTransfer` |
| Node.js 内部地址 | `127.0.0.1:3002` |
| Nginx 公网端口 | `16002` |
| 文件保存目录 | `/opt/FileTransfer/data/uploads` |
| systemd 服务 | `FileTransfer.service` |

访问地址：

```text
http://服务器公网IP:16002
```

请求转发过程：

```text
公网设备 → Nginx:16002 → Node.js:3002
```

## 项目结构

```text
FileTransfer/
├── backend/
│   └── server.js
├── data/
│   └── uploads/
├── deployment/
│   ├── nginx/
│   │   └── FileTransfer
│   └── systemd/
│       └── FileTransfer.service
├── frontend/
│   ├── app.js
│   ├── index.html
│   └── styles.css
├── package.json
└── README.md
```

## 本地运行

需要 Node.js 18 或更高版本。

```bash
npm install
npm start
```

浏览器访问：

```text
http://127.0.0.1:3002
```

## Ubuntu 服务器首次部署

以下命令全部使用 `root` 用户执行，不需要 `sudo`。

### 1. 安装基础软件

```bash
apt update
apt install -y git nginx curl ca-certificates

curl -fsSL https://deb.nodesource.com/setup_22.x -o nodesource_setup.sh
bash nodesource_setup.sh
apt install -y nodejs

node --version
npm --version
nginx -v
```

这里安装 Node.js 22，满足项目所需的 Node.js 18 或更高版本。

### 2. 创建项目目录并下载代码

`git clone` 会自动创建 `/opt/FileTransfer`：

```bash
mkdir -p /opt
git clone https://github.com/LIKE9426334946/FileTransfer.git /opt/FileTransfer
cd /opt/FileTransfer
git switch main
npm ci --omit=dev
mkdir -p /opt/FileTransfer/data/uploads
```

### 3. 创建 systemd 配置

仓库已经提供完整配置文件，复制到 systemd 目录：

```bash
cp /opt/FileTransfer/deployment/systemd/FileTransfer.service \
  /etc/systemd/system/FileTransfer.service

systemctl daemon-reload
systemctl enable FileTransfer
systemctl start FileTransfer
```

检查 Node.js 服务：

```bash
systemctl status FileTransfer --no-pager
curl http://127.0.0.1:3002/api/health
```

正常时会返回：

```json
{"ok":true}
```

### 4. 创建并启用 Nginx 配置

```bash
cp /opt/FileTransfer/deployment/nginx/FileTransfer \
  /etc/nginx/sites-available/FileTransfer

ln -sfn /etc/nginx/sites-available/FileTransfer \
  /etc/nginx/sites-enabled/FileTransfer
```

测试配置并启动 Nginx：

```bash
nginx -t
systemctl enable nginx
systemctl restart nginx
```

### 5. 检查两个端口

```bash
ss -lntp | grep -E ':3002|:16002'
curl http://127.0.0.1:16002/api/health
```

确保云服务器安全组或防火墙已经放行 TCP `16002` 端口，然后访问：

```text
http://服务器公网IP:16002
```

## 使用 wget 下载文件

在网页的文件列表中点击“复制 wget”，网页会复制一条完整命令：

```bash
wget "http://服务器公网IP:16002/api/files/download/文件名"
```

直接把复制的内容粘贴到终端执行即可，不需要添加其他 wget 参数。下载地址
以原始文件名结尾，因此 wget 会使用原文件名保存，不会保存成 `download`。

## 在线编辑 TXT 文件

上传 UTF-8 编码的 `.txt` 文件后，在文件列表中点击“编辑”即可打开网页编辑器。
修改完成后点击“保存”，也可以在电脑端按 `Ctrl + S` 或 `Command + S` 快速保存。

为避免浏览器加载过大的文本，在线编辑仅支持不超过 5 MB 的 TXT 文件。保存时会检查文件
是否已被其他设备修改；如果发生冲突，需要关闭编辑器并重新打开文件后再编辑。

## 后续更新项目

代码更新后执行：

```bash
cd /opt/FileTransfer
git pull origin main
npm ci --omit=dev
systemctl restart FileTransfer
```

如果 Nginx 配置也发生变化，再执行：

```bash
cp /opt/FileTransfer/deployment/nginx/FileTransfer \
  /etc/nginx/sites-available/FileTransfer
nginx -t
systemctl reload nginx
```

## 常用排查命令

```bash
systemctl status FileTransfer --no-pager
journalctl -u FileTransfer -n 100 --no-pager
nginx -t
tail -n 100 /var/log/nginx/error.log
```
