# syntax=docker/dockerfile:1
# ============================================================================
#  网络实训平台 · Web 部署镜像（零依赖 Node 服务）
#  ---------------------------------------------------------------------------
#  构建上下文 = **项目根目录**（不是 installer/，也不是 网络排障陪练/）：
#     cd "C:/Users/31532/WorkBuddy AI/2026-09-29-10-34-30"
#     docker build -f installer/Dockerfile -t networklab:2.1.0 .
#
#  为什么上下文是项目根：应用源码在 `网络排障陪练/` 子目录下，只有项目根才能
#  同时看到 installer/ 与 网络排障陪练/。
#
#  安全要点：**绝不使用 `COPY . .`**。应用目录里存在
#  `网络排障陪练/data/model-config.json`（含用户真实大模型 API Key），
#  一旦 COPY 进镜像就是密钥泄露。所以下面逐个目录显式 COPY，物理上排除 data/。
#  （.dockerignore 只在构建上下文根生效，因此仅靠它不保险，见 installer/.dockerignore）
# ============================================================================

FROM node:22-alpine

# 应用是零依赖的：dependencies 为空，无需 npm install，也就没有 npm ci 的产物层。
# 这既是优点（镜像小、构建快、无供应链风险），也意味着改了源码必须重建镜像。
LABEL org.opencontainers.image.title="网络实训平台" \
      org.opencontainers.image.description="《网络互联设备配置》课程 AI 实训平台（零依赖 Node 服务）" \
      org.opencontainers.image.version="2.1.0" \
      org.opencontainers.image.licenses="Proprietary"

WORKDIR /app

# ---- 只复制运行必需的源码，显式排除 data/ ----
COPY 网络排障陪练/package.json /app/package.json
COPY 网络排障陪练/index.html   /app/index.html
COPY 网络排障陪练/server       /app/server
COPY 网络排障陪练/assets       /app/assets

# 可写数据目录：模型密钥等运行时配置落在这里，用 volume 挂出来持久化
RUN mkdir -p /app/data && chown -R node:node /app

# ---- 运行时环境变量（值不含任何密钥，密钥由用户在前端「模型接入」页填，写进 /app/data） ----
ENV NODE_ENV=production \
    PORT=3000 \
    LOG_LEVEL=info \
    REQUEST_TIMEOUT_MS=80000 \
    NO_OPEN=1
# NO_OPEN=1：容器里不需要"自动打开浏览器"（该行为本来就只在 pkg 打包模式下触发）

EXPOSE 3000

# 数据卷：把 /app/data 声明成卷，docker run -v 或 compose 挂载即可持久化
VOLUME ["/app/data"]

# 健康检查：直接用 node 发请求，不依赖镜像里是否装了 curl/wget
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "require('http').get({host:'127.0.0.1',port:process.env.PORT||3000,path:'/api/health',timeout:4000},r=>{process.exit(r.statusCode===200?0:1)}).on('error',()=>process.exit(1)).on('timeout',()=>process.exit(1))"

# node:22-alpine 自带 node 用户（uid 1000），降权运行
USER node

CMD ["node", "server/index.js"]
