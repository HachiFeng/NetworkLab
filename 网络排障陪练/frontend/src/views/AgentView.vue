<template>
  <div class="page-shell">
    <div class="sub-bar">
      <a-tabs :active-key="store.tab" type="rounded" size="small" @change="onSelectTab">
        <a-tab-pane key="chat" title="AI 助教" />
        <a-tab-pane key="kb" title="课程知识库" />
        <a-tab-pane key="cmd" title="VRP 命令速查" />
      </a-tabs>

      <a-button
        v-if="store.tab === 'chat'"
        size="small"
        :disabled="!messages.length"
        @click="clearChat"
      >
        清空对话
      </a-button>
    </div>

    <!-- Tab 1: AI 助教 -->
    <div v-if="store.tab === 'chat'" class="chat-shell">
      <div ref="chatScrollEl" class="chat-messages">
        <div v-if="!messages.length" class="chat-welcome">
          <div class="welcome-head">
            <div class="welcome-ico"><icon-robot /></div>
            <div>
              <div class="welcome-title">AI 网络实训助教</div>
              <div class="sub-text">
                当前驱动：{{ store.health.agentMode === 'model' ? '大模型接入' : '本地课程知识库' }} ·
                支持概念答疑与故障排查分层引导
              </div>
            </div>
          </div>

          <div class="quick-pills">
            <a-button
              v-for="q in quickQuestions"
              :key="q"
              size="small"
              shape="round"
              type="secondary"
              @click="askQuestion(q)"
            >
              {{ q }}
            </a-button>
          </div>
        </div>

        <div
          v-for="msg in messages"
          :key="msg.id"
          class="msg-row"
          :class="msg.role"
        >
          <div class="msg-card">
            <div class="msg-head">
              <span class="msg-author">{{ msg.role === 'user' ? '我' : 'AI 助教' }}</span>
              <a-tag v-if="msg.modeLabel" size="small" color="arcoblue">{{ msg.modeLabel }}</a-tag>
            </div>
            <div class="msg-body">{{ msg.text }}</div>
            <div v-if="msg.ask" class="msg-ask">
              <strong>进一步思考：</strong>{{ msg.ask }}
            </div>
            <div v-if="msg.entries && msg.entries.length" class="msg-refs">
              <span class="sub-text">参考知识库：</span>
              <a-tag
                v-for="refItem in msg.entries"
                :key="refItem.id"
                size="small"
                color="arcoblue"
                bordered
                class="ref-tag"
                @click="jumpToKb(refItem.id)"
              >
                {{ refItem.title }}
              </a-tag>
            </div>
          </div>
        </div>

        <div v-if="asking" class="msg-row assistant">
          <div class="msg-card sub-text">
            <a-spin size="small" /> 正在检索课程知识库并组织回复...
          </div>
        </div>
      </div>

      <form class="chat-input-bar" @submit.prevent="askQuestion(chatInput)">
        <a-input
          v-model="chatInput"
          placeholder="输入网络概念、VRP 命令疑问或故障现象，回车发送..."
          :disabled="asking"
          allow-clear
          @press-enter="askQuestion(chatInput)"
        />
        <a-button
          type="primary"
          html-type="submit"
          :loading="asking"
          :disabled="!chatInput.trim()"
        >
          <template #icon><icon-send /></template>
          发送
        </a-button>
      </form>
    </div>

    <!-- Tab 2: 课程知识库 -->
    <div v-else-if="store.tab === 'kb'" class="page-fixed">
      <aside class="kb-cat-sider">
        <a-menu
          :selected-keys="[kbCat || '__all__']"
          @menu-item-click="onKbMenuClick"
        >
          <a-menu-item key="__all__">
            <div class="cat-menu-row">
              <span>全部分类</span>
              <span class="mono sub-text">{{ kbTotalCount }}</span>
            </div>
          </a-menu-item>
          <a-menu-item v-for="c in kbCategories" :key="c.name">
            <div class="cat-menu-row">
              <span class="cat-name">{{ c.name }}</span>
              <span class="mono sub-text">{{ c.count }}</span>
            </div>
          </a-menu-item>
        </a-menu>
      </aside>

      <div class="kb-list-pane">
        <div class="kb-search-wrap">
          <a-input-search
            v-model="kbQuery"
            placeholder="搜索知识条目..."
            allow-clear
            size="small"
            @input="debouncedLoadKb"
            @clear="loadKbList"
            @search="loadKbList"
          />
        </div>
        <div class="kb-list-scroll">
          <div
            v-for="item in kbItems"
            :key="item.id"
            class="kb-item"
            :class="{ active: kbDetail && kbDetail.id === item.id }"
            @click="openKbEntry(item.id)"
          >
            <div class="kb-item-title">{{ item.title }}</div>
            <div class="kb-item-summary">{{ item.summary }}</div>
            <a-tag size="small" class="kb-item-tag">{{ item.category }}</a-tag>
          </div>
          <a-empty v-if="!kbItems.length" description="未找到匹配的知识条目" />
        </div>
      </div>

      <section class="kb-detail-pane">
        <a-empty v-if="!kbDetail" description="从左侧选择一条课程知识开始阅读" />
        <div v-else class="kb-article">
          <a-descriptions
            :data="kbMetaDesc"
            :column="2"
            size="small"
            bordered
            style="margin-bottom: 16px"
          />

          <h2 class="article-title">{{ kbDetail.title }}</h2>
          <p class="article-summary">{{ kbDetail.summary }}</p>

          <a-card title="核心要点" size="small" :bordered="true" style="margin-bottom: 14px">
            <ul class="bullet-list">
              <li v-for="(line, idx) in kbDetail.content || []" :key="idx">{{ line }}</li>
            </ul>
          </a-card>

          <a-alert v-if="kbDetail.ask" type="info" title="自测思考" style="margin-bottom: 14px">
            {{ kbDetail.ask }}
          </a-alert>

          <div v-if="kbDetail.keywords && kbDetail.keywords.length" class="detail-block">
            <div class="block-label">关键词</div>
            <a-space wrap size="mini">
              <a-tag v-for="k in kbDetail.keywords" :key="k" size="small">{{ k }}</a-tag>
            </a-space>
          </div>

          <div v-if="normalizedRelated.length" class="detail-block">
            <div class="block-label">相关延伸</div>
            <a-space wrap size="small">
              <a-button
                v-for="rel in normalizedRelated"
                :key="rel.id"
                size="small"
                type="outline"
                @click="openKbEntry(rel.id)"
              >
                {{ rel.title || rel.id }}
              </a-button>
            </a-space>
          </div>
        </div>
      </section>
    </div>

    <!-- Tab 3: VRP 命令速查 -->
    <div v-else class="page-scroll">
      <a-card :bordered="true" class="cmd-card">
        <div class="cmd-toolbar">
          <a-space wrap size="small">
            <a-select
              v-model="cmdCat"
              size="small"
              style="width: 160px"
              @change="loadCmdList"
            >
              <a-option value="">全部命令 ({{ cmdTotalCount }})</a-option>
              <a-option v-for="c in cmdCategories" :key="c.id" :value="c.id">
                {{ c.name }} ({{ c.count }})
              </a-option>
            </a-select>

            <a-input-search
              v-model="cmdQuery"
              size="small"
              style="width: 260px"
              placeholder="按命令名或功能过滤..."
              allow-clear
              @input="debouncedLoadCmd"
              @clear="loadCmdList"
              @search="loadCmdList"
            />
          </a-space>
          <span class="sub-text">共 {{ cmdItems.length }} 条命令</span>
        </div>

        <a-table
          :data="cmdItems"
          :pagination="{ pageSize: 12 }"
          size="small"
          row-key="id"
          :bordered="false"
        >
          <template #columns>
            <a-table-column title="命令" :width="190">
              <template #cell="{ record }">
                <span class="mono cmd-name">{{ record.name }}</span>
              </template>
            </a-table-column>
            <a-table-column title="语法模板" :width="260" ellipsis tooltip>
              <template #cell="{ record }">
                <code class="mono cmd-syntax">{{ record.syntax || record.name }}</code>
              </template>
            </a-table-column>
            <a-table-column title="功能说明" data-index="summary" ellipsis tooltip />
            <a-table-column title="适用设备" :width="120">
              <template #cell="{ record }">
                <a-tag size="small">{{ record.device || '通用' }}</a-tag>
              </template>
            </a-table-column>
            <a-table-column title="操作" :width="140" align="right">
              <template #cell="{ record }">
                <a-space size="mini">
                  <a-button size="mini" type="text" @click="copyTemplate(record.syntax || record.name)">
                    复制
                  </a-button>
                  <a-button size="mini" type="text" @click="openCmdDrawer(record.id)">
                    详情
                  </a-button>
                </a-space>
              </template>
            </a-table-column>
          </template>
        </a-table>
      </a-card>

      <a-drawer
        v-model:visible="cmdDrawerOpen"
        :width="520"
        :title="cmdDetail ? cmdDetail.name : '命令详情'"
        :footer="false"
      >
        <div v-if="cmdDetail" class="cmd-drawer-body">
          <p class="article-summary">{{ cmdDetail.summary }}</p>

          <div class="detail-block">
            <div class="block-head">
              <span class="block-label">命令语法</span>
              <a-button size="mini" type="text" @click="copyTemplate(cmdDetail.syntax || cmdDetail.name)">
                <template #icon><icon-copy /></template>
                复制语法
              </a-button>
            </div>
            <pre class="code-box mono">{{ cmdDetail.syntax }}</pre>
          </div>

          <div v-if="cmdDetail.params && cmdDetail.params.length" class="detail-block">
            <div class="block-label">参数说明</div>
            <a-table :data="cmdDetail.params" :pagination="false" size="small" :bordered="true">
              <template #columns>
                <a-table-column title="参数" data-index="name" :width="150" />
                <a-table-column title="说明" data-index="desc" />
              </template>
            </a-table>
          </div>

          <div v-if="cmdDetail.example" class="detail-block">
            <div class="block-head">
              <span class="block-label">配置示例</span>
              <a-button size="mini" type="text" @click="copyTemplate(cmdDetail.example)">
                <template #icon><icon-copy /></template>
                复制示例
              </a-button>
            </div>
            <pre class="code-box mono">{{ cmdDetail.example }}</pre>
          </div>

          <div v-if="cmdDetail.notes && cmdDetail.notes.length" class="detail-block">
            <div class="block-label">注意事项</div>
            <ul class="bullet-list">
              <li v-for="(n, idx) in cmdDetail.notes" :key="idx">{{ n }}</li>
            </ul>
          </div>
        </div>
      </a-drawer>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { api } from '../api';
import { navigate } from '../router';
import { store, toast } from '../store';

/* --- Tab 1: AI 助教 --- */
const messages = ref([]);
const chatInput = ref('');
const asking = ref(false);
const chatScrollEl = ref(null);

const quickQuestions = [
  'Trunk 端口和 Access 端口有什么区别？',
  '能 ping 通公网 IP 但打不开网页怎么排查？',
  '静态路由去程通但回程不通怎么定位？',
  'OSPF 为什么必须配置反掩码？'
];

async function askQuestion(raw) {
  const question = String(raw || '').trim();
  if (!question || asking.value) return;
  chatInput.value = '';

  const history = messages.value.slice(-10).map((m) => ({
    role: m.role,
    content: m.text
  }));

  messages.value.push({ id: `u-${Date.now()}`, role: 'user', text: question });
  asking.value = true;
  await scrollChatBottom();

  try {
    const res = await api.agentAsk({ question, history });
    messages.value.push({
      id: `a-${Date.now()}`,
      role: 'assistant',
      text: (res && res.reply) || '暂无回复内容。',
      ask: res && res.ask ? res.ask : '',
      entries: (res && res.entries) || [],
      modeLabel: res && res.mode === 'model' ? `模型 · ${res.model || ''}` : '本地知识库'
    });
  } catch (err) {
    messages.value.push({
      id: `e-${Date.now()}`,
      role: 'assistant',
      text: `请求失败：${err.message}`
    });
  } finally {
    asking.value = false;
    await scrollChatBottom();
  }
}

function clearChat() {
  messages.value = [];
}

async function scrollChatBottom() {
  await nextTick();
  if (chatScrollEl.value) {
    chatScrollEl.value.scrollTop = chatScrollEl.value.scrollHeight;
  }
}

/* --- Tab 2: 知识库 --- */
const kbCategories = ref([]);
const kbItems = ref([]);
const kbCat = ref('');
const kbQuery = ref('');
const kbDetail = ref(null);
let kbTimer = null;

const kbTotalCount = computed(() =>
  kbCategories.value.reduce((s, c) => s + (c.count || 0), 0)
);

const kbMetaDesc = computed(() => {
  if (!kbDetail.value) return [];
  return [
    { label: '条目编号', value: kbDetail.value.id },
    { label: '所属分类', value: kbDetail.value.category }
  ];
});

const normalizedRelated = computed(() => {
  const rel = kbDetail.value && kbDetail.value.related;
  if (!rel) return [];
  if (Array.isArray(rel)) {
    return rel.map((r) => (typeof r === 'string' ? { id: r, title: r } : r));
  }
  if (typeof rel === 'object' && Array.isArray(rel.kb)) {
    return rel.kb;
  }
  return [];
});

async function loadKbCategories() {
  try {
    const res = await api.kbCategories();
    kbCategories.value = (res && res.categories) || [];
  } catch {}
}

async function loadKbList() {
  try {
    const res = await api.kbList(kbCat.value, kbQuery.value.trim());
    kbItems.value = (res && res.items) || [];
    if (!kbDetail.value && kbItems.value.length) {
      openKbEntry(kbItems.value[0].id);
    }
  } catch (err) {
    toast(`加载知识库失败：${err.message}`, 'bad');
  }
}

function debouncedLoadKb() {
  clearTimeout(kbTimer);
  kbTimer = setTimeout(loadKbList, 200);
}

function onKbMenuClick(key) {
  kbCat.value = key === '__all__' ? '' : key;
  loadKbList();
}

async function openKbEntry(id) {
  try {
    kbDetail.value = await api.kbEntry(id);
  } catch (err) {
    toast(`读取知识详情失败：${err.message}`, 'bad');
  }
}

function jumpToKb(id) {
  navigate('agent', 'kb');
  openKbEntry(id);
}

/* --- Tab 3: 命令速查 --- */
const cmdCategories = ref([]);
const cmdTotalCount = ref(0);
const cmdItems = ref([]);
const cmdCat = ref('');
const cmdQuery = ref('');
const cmdDetail = ref(null);
const cmdDrawerOpen = ref(false);
let cmdTimer = null;

async function loadCmdCategories() {
  try {
    const res = await api.cmdCategories();
    cmdCategories.value = (res && res.categories) || [];
    cmdTotalCount.value = (res && res.total) || 0;
  } catch {}
}

async function loadCmdList() {
  try {
    const res = await api.cmdList(cmdCat.value, cmdQuery.value.trim());
    cmdItems.value = (res && res.items) || [];
  } catch (err) {
    toast(`加载命令库失败：${err.message}`, 'bad');
  }
}

function debouncedLoadCmd() {
  clearTimeout(cmdTimer);
  cmdTimer = setTimeout(loadCmdList, 200);
}

async function openCmdDrawer(id) {
  try {
    cmdDetail.value = await api.cmdEntry(id);
    cmdDrawerOpen.value = true;
  } catch (err) {
    toast(`读取命令详情失败：${err.message}`, 'bad');
  }
}

async function copyTemplate(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('已复制到剪贴板', 'ok');
  } catch {
    toast('复制失败，请手动复制', 'warn');
  }
}

function onSelectTab(tabId) {
  navigate('agent', tabId);
}

watch(
  () => store.tab,
  (tab) => {
    if (tab === 'kb' && !kbCategories.value.length) {
      loadKbCategories();
      loadKbList();
    } else if (tab === 'cmd' && !cmdCategories.value.length) {
      loadCmdCategories();
      loadCmdList();
    }
  },
  { immediate: true }
);

onMounted(() => {
  if (store.tab === 'kb') {
    loadKbCategories();
    loadKbList();
  } else if (store.tab === 'cmd') {
    loadCmdCategories();
    loadCmdList();
  }
});
</script>

<style scoped>
.sub-bar {
  height: 46px;
  padding: 0 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: var(--color-bg-2);
  border-bottom: 1px solid var(--color-border-2);
  flex-shrink: 0;
}

.sub-bar :deep(.arco-tabs-content) {
  display: none;
}

.sub-bar :deep(.arco-tabs-nav::before) {
  display: none;
}

/* AI 助教 */
.chat-shell {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.chat-messages {
  flex: 1;
  overflow-y: auto;
  padding: var(--pane-pad);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.chat-welcome {
  max-width: 680px;
  margin: 36px auto 0;
  padding: 20px 22px;
  border-radius: 10px;
  background: var(--color-bg-2);
  border: 1px solid var(--color-border-2);
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.welcome-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.welcome-ico {
  width: 38px;
  height: 38px;
  border-radius: 8px;
  background: var(--color-primary-light-1);
  color: rgb(var(--primary-6));
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
}

.welcome-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--color-text-1);
}

.quick-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.msg-row {
  display: flex;
}

.msg-row.user {
  justify-content: flex-end;
}

.msg-card {
  max-width: 760px;
  padding: 11px 14px;
  border-radius: 10px;
  background: var(--color-bg-2);
  border: 1px solid var(--color-border-2);
}

.msg-row.user .msg-card {
  background: var(--color-primary-light-1);
  border-color: rgba(22, 93, 255, 0.2);
}

.msg-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}

.msg-author {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-2);
}

.msg-body {
  white-space: pre-wrap;
  word-break: break-word;
  line-height: 1.65;
  color: var(--color-text-1);
}

.msg-ask {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--color-border-2);
  font-size: 12.5px;
  color: var(--color-text-2);
}

.msg-refs {
  margin-top: 8px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.ref-tag {
  cursor: pointer;
}

.chat-input-bar {
  display: flex;
  gap: 10px;
  padding: 12px 16px;
  background: var(--color-bg-2);
  border-top: 1px solid var(--color-border-2);
}

/* 知识库三栏 */
.kb-cat-sider {
  width: 204px;
  flex-shrink: 0;
  background: var(--color-bg-2);
  border-right: 1px solid var(--color-border-2);
  overflow-y: auto;
  padding: 6px 4px;
}

.cat-menu-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.cat-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kb-list-pane {
  width: 296px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--color-border-2);
  background: var(--page-bg);
}

.kb-search-wrap {
  padding: 10px;
  background: var(--color-bg-2);
  border-bottom: 1px solid var(--color-border-2);
}

.kb-list-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.kb-item {
  padding: 10px 12px;
  border-radius: 6px;
  background: var(--color-bg-2);
  border: 1px solid var(--color-border-2);
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
}

.kb-item:hover {
  border-color: var(--color-border-4);
}

.kb-item.active {
  border-color: rgb(var(--primary-6));
  background: var(--color-primary-light-1);
}

.kb-item-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-1);
}

.kb-item-summary {
  font-size: 12px;
  color: var(--color-text-3);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.kb-item-tag {
  display: inline-flex;
  width: fit-content;
}

.kb-detail-pane {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  padding: 20px 24px;
  background: var(--color-bg-2);
}

.kb-article {
  max-width: 780px;
}

.article-title {
  margin: 0 0 8px;
  font-size: 18px;
  font-weight: 600;
  color: var(--color-text-1);
}

.article-summary {
  margin: 0 0 16px;
  color: var(--color-text-2);
  line-height: 1.6;
}

.bullet-list {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  line-height: 1.6;
}

.detail-block {
  margin-bottom: 16px;
}

.block-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
}

.block-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-1);
  margin-bottom: 6px;
}

.code-box {
  margin: 0;
  padding: 10px 12px;
  border-radius: 6px;
  background: var(--term-bg);
  color: var(--term-fg);
  font-size: 12.5px;
  overflow-x: auto;
  line-height: 1.55;
}

/* 命令速查 */
.cmd-card {
  border-radius: 8px;
}

.cmd-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}

.cmd-name {
  font-weight: 600;
  color: rgb(var(--primary-6));
}

.cmd-syntax {
  font-size: 12px;
  color: var(--color-text-2);
}

.sub-text {
  font-size: 12px;
  color: var(--color-text-3);
}
</style>
