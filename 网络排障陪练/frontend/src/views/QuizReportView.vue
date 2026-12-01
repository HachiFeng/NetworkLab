<template>
  <div class="page-shell">
    <div class="sub-bar no-print">
      <a-tabs :active-key="store.tab" type="rounded" size="small" @change="onSelectTab">
        <a-tab-pane key="exam" title="随堂测验" />
        <a-tab-pane key="wrong" :title="`错题本 (${wrongList.length})`" />
        <a-tab-pane key="report" title="实验报告生成" />
      </a-tabs>

      <a-space size="small">
        <a-tag
          size="small"
          :color="store.recordsSyncStatus === 'synced' ? 'green' : store.recordsSyncStatus === 'local' ? 'orange' : 'arcoblue'"
        >
          {{ store.recordsSyncStatus === 'synced' ? '已同步服务端' : store.recordsSyncStatus === 'local' ? '仅本地缓存' : '同步中' }}
        </a-tag>
        <a-button size="small" @click="exportLearningArchive">
          <template #icon><icon-download /></template>
          导出档案
        </a-button>
        <a-button size="small" @click="triggerArchiveImport">
          <template #icon><icon-upload /></template>
          导入档案
        </a-button>
        <input ref="archiveInputRef" type="file" accept=".json,application/json" style="display: none" @change="onArchiveFileChange" />

        <template v-if="store.tab === 'exam'">
          <a-button v-if="submitted" size="small" type="primary" @click="startNewQuiz">
            重新抽题测验
          </a-button>
          <a-button v-else size="small" type="primary" :disabled="!paper.length" @click="submitQuiz">
            交卷评分
          </a-button>
        </template>
        <template v-else-if="store.tab === 'wrong'">
          <a-button size="small" type="primary" :disabled="!wrongList.length" @click="retryWrongQuestions">
            一键重练错题
          </a-button>
          <a-button size="small" status="danger" :disabled="!wrongList.length" @click="clearWrongBook">
            清空错题本
          </a-button>
        </template>
        <template v-else>
          <a-button size="small" @click="exportMarkdown">
            <template #icon><icon-download /></template>
            导出 .md
          </a-button>
          <a-button size="small" type="primary" @click="printReport">
            <template #icon><icon-printer /></template>
            打印 / 导出 PDF
          </a-button>
        </template>
      </a-space>
    </div>

    <!-- Tab 1: 随堂测验 -->
    <div v-if="store.tab === 'exam'" class="page-scroll">
      <a-card :bordered="true" class="quiz-bar">
        <div class="quiz-bar-inner">
          <a-space wrap size="small">
            <a-select v-model="selectedTopic" size="small" style="width: 150px" @change="startNewQuiz">
              <a-option v-for="t in QUIZ_TOPICS" :key="t" :value="t">{{ t }}</a-option>
            </a-select>
            <a-radio-group v-model="quizCount" type="button" size="small" @change="startNewQuiz">
              <a-radio :value="5">5 题</a-radio>
              <a-radio :value="10">10 题</a-radio>
              <a-radio :value="15">15 题</a-radio>
            </a-radio-group>
            <a-button size="small" @click="startNewQuiz">换一批题</a-button>
          </a-space>
          <span class="sub-text">
            已作答 {{ answeredCount }} / {{ paper.length }} 题（题库共 {{ QUIZ_BANK.length }} 题）
          </span>
        </div>
      </a-card>

      <!-- 交卷得分概览 -->
      <a-card v-if="submitted" :bordered="true" class="score-card">
        <div class="score-hero">
          <a-progress
            type="circle"
            :percent="scoreResult.score / 100"
            :status="scoreResult.score >= 80 ? 'success' : scoreResult.score >= 60 ? 'warning' : 'danger'"
          >
            <template #text>{{ scoreResult.score }}</template>
          </a-progress>
          <div class="score-info">
            <div class="score-title">
              本次得分：{{ scoreResult.score }} 分（正确 {{ scoreResult.correct }} / {{ paper.length }} 题）
            </div>
            <div class="sub-text">
              正确率 {{ scoreResult.score }}% ·
              {{ scoreResult.wrongCount > 0 ? `${scoreResult.wrongCount} 道错题已自动收录至错题本` : '全部答对，表现优秀！' }}
            </div>
          </div>
        </div>
      </a-card>

      <div class="question-list">
        <a-card v-for="(q, idx) in paper" :key="q.id" :bordered="true" class="q-card">
          <template #title>
            <a-space size="small">
              <a-tag color="arcoblue" class="mono">第 {{ idx + 1 }} 题</a-tag>
              <a-tag size="small">{{ q.topic }}</a-tag>
              <a-tag
                v-if="submitted"
                size="small"
                :color="answers[q.id] === q.answer ? 'green' : 'red'"
              >
                {{ answers[q.id] === q.answer ? '正确' : '错误' }}
              </a-tag>
            </a-space>
          </template>

          <div class="q-title">{{ q.question }}</div>

          <a-radio-group
            v-model="answers[q.id]"
            direction="vertical"
            :disabled="submitted"
            class="opt-group"
          >
            <a-radio
              v-for="(opt, oi) in q.options"
              :key="oi"
              :value="oi"
              class="opt-row"
              :class="{
                'opt-ok': submitted && oi === q.answer,
                'opt-bad': submitted && answers[q.id] === oi && oi !== q.answer
              }"
            >
              <span class="mono" style="margin-right: 6px">{{ LETTERS[oi] }}.</span>{{ opt }}
            </a-radio>
          </a-radio-group>

          <a-alert
            v-if="submitted"
            :type="answers[q.id] === q.answer ? 'success' : 'warning'"
            style="margin-top: 12px"
            :title="`标准答案：${LETTERS[q.answer]}`"
          >
            {{ q.explain }}
          </a-alert>
        </a-card>
      </div>
    </div>

    <!-- Tab 2: 错题本 -->
    <div v-else-if="store.tab === 'wrong'" class="page-scroll">
      <a-empty v-if="!wrongList.length" description="错题本为空，完成随堂测验后错题会自动汇总在此" />
      <div v-else class="question-list">
        <a-card v-for="item in wrongList" :key="item.id" :bordered="true" class="q-card">
          <template #title>
            <a-space size="small">
              <a-tag color="red" class="mono">{{ item.id }}</a-tag>
              <a-tag size="small">{{ item.topic }}</a-tag>
              <span class="sub-text">错题次数：{{ item.wrongTimes || 1 }}</span>
            </a-space>
          </template>
          <template #extra>
            <a-button size="mini" type="text" status="success" @click="removeWrong(item.id)">
              <template #icon><icon-check /></template>
              已掌握移除
            </a-button>
          </template>

          <div class="q-title">{{ item.question }}</div>
          <div class="wrong-opts">
            <div
              v-for="(opt, oi) in item.options"
              :key="oi"
              class="wrong-opt-line"
              :class="{ ok: oi === item.answer }"
            >
              <span class="mono">{{ LETTERS[oi] }}.</span> {{ opt }}
              <a-tag v-if="oi === item.answer" size="small" color="green" style="margin-left: 6px">标准答案</a-tag>
            </div>
          </div>
          <a-alert type="info" style="margin-top: 10px" title="解析">
            {{ item.explain }}
          </a-alert>
        </a-card>
      </div>
    </div>

    <!-- Tab 3: 实验报告生成 -->
    <div v-else class="page-fixed report-grid">
      <section class="report-form-col no-print">
        <a-card title="实验报告信息填写" :bordered="true" class="report-card">
          <template #extra>
            <a-button size="mini" type="text" @click="fillFromRecords">
              自动填充近期实训记录
            </a-button>
          </template>
          <a-form layout="vertical" size="small">
            <a-form-item label="实验名称">
              <a-input v-model="reportForm.title" />
            </a-form-item>
            <a-row :gutter="10">
              <a-col :span="8">
                <a-form-item label="姓名">
                  <a-input v-model="reportForm.studentName" placeholder="张三" />
                </a-form-item>
              </a-col>
              <a-col :span="8">
                <a-form-item label="学号">
                  <a-input v-model="reportForm.studentId" class="mono" placeholder="20260101" />
                </a-form-item>
              </a-col>
              <a-col :span="8">
                <a-form-item label="班级">
                  <a-input v-model="reportForm.className" placeholder="网络工程 1 班" />
                </a-form-item>
              </a-col>
            </a-row>
            <a-form-item label="实验目的与环境">
              <a-textarea v-model="reportForm.objective" :auto-size="{ minRows: 2, maxRows: 4 }" />
            </a-form-item>
            <a-form-item label="核心拓扑与 VRP 配置摘录">
              <a-textarea v-model="reportForm.configSnippet" class="mono" :auto-size="{ minRows: 4, maxRows: 8 }" />
            </a-form-item>
            <a-form-item label="故障排查过程与总结">
              <a-textarea v-model="reportForm.summary" :auto-size="{ minRows: 3, maxRows: 6 }" />
            </a-form-item>
          </a-form>
        </a-card>
      </section>

      <section class="report-preview-col">
        <div class="report-paper">
          <h1 class="rp-h1">网络工程实训报告</h1>
          <div class="rp-meta-grid">
            <div><strong>实验名称：</strong>{{ reportForm.title || '—' }}</div>
            <div><strong>实验日期：</strong>{{ todayStr }}</div>
            <div><strong>学生姓名：</strong>{{ reportForm.studentName || '—' }}</div>
            <div><strong>学号：</strong><span class="mono">{{ reportForm.studentId || '—' }}</span></div>
            <div><strong>班级：</strong>{{ reportForm.className || '—' }}</div>
            <div><strong>实训平台：</strong>NetworkLab v{{ store.versionInfo.version || '3.0.0' }}</div>
          </div>

          <h2 class="rp-h2">一、实验目的与环境</h2>
          <p class="rp-p">{{ reportForm.objective || '—' }}</p>

          <h2 class="rp-h2">二、核心配置脚本摘录</h2>
          <pre class="rp-pre mono">{{ reportForm.configSnippet || '（暂未填写配置摘录）' }}</pre>

          <h2 class="rp-h2">三、实训与评测验证记录</h2>
          <table v-if="recentReportRecords.length" class="rp-table">
            <thead>
              <tr>
                <th>时间</th>
                <th>项目</th>
                <th>详情</th>
                <th>结果</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in recentReportRecords" :key="r.id">
                <td class="mono">{{ r.ts.slice(0, 16).replace('T', ' ') }}</td>
                <td>{{ r.title }}</td>
                <td>{{ r.detail }}</td>
                <td>{{ r.score !== null ? `${r.score} 分` : r.result }}</td>
              </tr>
            </tbody>
          </table>
          <p v-else class="rp-p">（暂无自动记录，可先完成引导实训、排障工单或随堂测验）</p>

          <h2 class="rp-h2">四、排障过程与心得总结</h2>
          <p class="rp-p">{{ reportForm.summary || '—' }}</p>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { QUIZ_BANK, QUIZ_TOPICS } from '../data/quizBank';
import { navigate } from '../router';
import {
  store,
  addRecord,
  setWrongBook,
  updateProfile,
  updateReportDraft,
  exportLearningArchive,
  importLearningArchive,
  toast
} from '../store';

const LETTERS = ['A', 'B', 'C', 'D'];

const archiveInputRef = ref(null);
const selectedTopic = ref('全部专题');
const quizCount = ref(10);
const paper = ref([]);
const answers = reactive({});
const submitted = ref(false);
const wrongList = computed(() => store.wrongBook);

function triggerArchiveImport() {
  if (archiveInputRef.value) archiveInputRef.value.click();
}

async function onArchiveFileChange(ev) {
  const file = ev.target && ev.target.files && ev.target.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    await importLearningArchive(text);
    syncFormFromStore();
  } catch (err) {
    toast(err.message || '导入失败，请确认是有效的学习档案 JSON', 'bad');
  } finally {
    ev.target.value = '';
  }
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function startNewQuiz(customQuestions = null) {
  submitted.value = false;
  Object.keys(answers).forEach((k) => delete answers[k]);
  if (Array.isArray(customQuestions) && customQuestions.length) {
    paper.value = customQuestions;
    return;
  }
  const pool = selectedTopic.value === '全部专题'
    ? QUIZ_BANK
    : QUIZ_BANK.filter((q) => q.topic === selectedTopic.value);
  paper.value = shuffle(pool).slice(0, Math.min(quizCount.value, pool.length));
}

const answeredCount = computed(() =>
  paper.value.filter((q) => answers[q.id] !== undefined).length
);

const scoreResult = computed(() => {
  const total = paper.value.length || 1;
  const correct = paper.value.filter((q) => answers[q.id] === q.answer).length;
  return {
    correct,
    wrongCount: total - correct,
    score: Math.round((correct / total) * 100)
  };
});

function submitQuiz() {
  if (!paper.value.length) return;
  submitted.value = true;
  const wrongMap = new Map(wrongList.value.map((w) => [w.id, { ...w }]));
  for (const q of paper.value) {
    if (answers[q.id] !== q.answer) {
      const prev = wrongMap.get(q.id);
      wrongMap.set(q.id, {
        ...q,
        wrongTimes: prev ? (prev.wrongTimes || 1) + 1 : 1
      });
    }
  }
  setWrongBook(Array.from(wrongMap.values()));

  addRecord({
    type: 'eval',
    title: `随堂测验 · ${selectedTopic.value}`,
    detail: `答对 ${scoreResult.value.correct}/${paper.value.length} 题`,
    result: scoreResult.value.score >= 60 ? '测验通过' : '待巩固',
    score: scoreResult.value.score
  });
  toast(`交卷完成：${scoreResult.value.score} 分`, scoreResult.value.score >= 80 ? 'ok' : 'info');
}

function retryWrongQuestions() {
  if (!wrongList.value.length) return;
  navigate('quiz', 'exam');
  startNewQuiz(wrongList.value.map((w) => ({ ...w })));
  toast(`已载入 ${wrongList.value.length} 道错题重练`, 'info');
}

function removeWrong(id) {
  setWrongBook(wrongList.value.filter((w) => w.id !== id));
  toast('已移出错题本', 'ok');
}

function clearWrongBook() {
  setWrongBook([]);
  toast('已清空错题本', 'info');
}

/* Tab 3: 实验报告 */
const todayStr = new Date().toISOString().slice(0, 10);
const reportForm = reactive({
  title: (store.reportDraft && store.reportDraft.title) || '企业园区网 VLAN 划分、Trunk 互联与路由排障综合实训',
  studentName: store.profile.studentName || '',
  studentId: store.profile.studentId || '',
  className: store.profile.className || '',
  objective: (store.reportDraft && store.reportDraft.objective) || '掌握华为 VRP 交换机 VLAN 划分、Access/Trunk 接口配置、静态路由/OSPF 互通验证，以及基于分层思路的网络故障定位方法。',
  configSnippet: (store.reportDraft && store.reportDraft.configSnippet) || `sysname SW1
vlan batch 10 20
interface GigabitEthernet0/0/1
 port link-type access
 port default vlan 10
interface GigabitEthernet0/0/24
 port link-type trunk
 port trunk allow-pass vlan 10 20`,
  summary: (store.reportDraft && store.reportDraft.summary) || '本次实训完成了双交换机跨 VLAN 组网验证，定位并修复了 Trunk 漏放业务 VLAN 与回程路由缺失问题，终端双向 Ping 测试 100% 连通。'
});

function syncFormFromStore() {
  reportForm.studentName = store.profile.studentName || '';
  reportForm.studentId = store.profile.studentId || '';
  reportForm.className = store.profile.className || '';
  if (store.reportDraft) {
    if (store.reportDraft.title) reportForm.title = store.reportDraft.title;
    if (store.reportDraft.objective) reportForm.objective = store.reportDraft.objective;
    if (store.reportDraft.configSnippet) reportForm.configSnippet = store.reportDraft.configSnippet;
    if (store.reportDraft.summary) reportForm.summary = store.reportDraft.summary;
  }
}

watch(
  () => [reportForm.studentName, reportForm.studentId, reportForm.className],
  ([studentName, studentId, className]) => {
    updateProfile({ studentName, studentId, className });
  }
);

watch(
  () => [reportForm.title, reportForm.objective, reportForm.configSnippet, reportForm.summary],
  ([title, objective, configSnippet, summary]) => {
    updateReportDraft({ title, objective, configSnippet, summary });
  }
);

watch(
  () => [store.profile.studentName, store.profile.studentId, store.profile.className, store.reportDraft],
  () => {
    if (!reportForm.studentName && store.profile.studentName) reportForm.studentName = store.profile.studentName;
    if (!reportForm.studentId && store.profile.studentId) reportForm.studentId = store.profile.studentId;
    if (!reportForm.className && store.profile.className) reportForm.className = store.profile.className;
  }
);

const recentReportRecords = computed(() => store.records.slice(0, 8));

function fillFromRecords() {
  if (!store.records.length) {
    toast('当前暂无历史学习记录可填充', 'warn');
    return;
  }
  const lines = store.records.slice(0, 5).map((r) => `- [${r.result}] ${r.title}：${r.detail}`);
  reportForm.summary = `近期完成实训与排障记录汇总：\n${lines.join('\n')}`;
  toast('已将近期学习记录填入总结', 'ok');
}

function buildMarkdown() {
  const recLines = recentReportRecords.value.length
    ? recentReportRecords.value
        .map((r) => `| ${r.ts.slice(0, 16).replace('T', ' ')} | ${r.title} | ${r.detail} | ${r.score !== null ? r.score + ' 分' : r.result} |`)
        .join('\n')
    : '| — | 暂无记录 | — | — |';

  return `# 网络工程实训报告

- **实验名称**：${reportForm.title}
- **实验日期**：${todayStr}
- **学生姓名**：${reportForm.studentName || '—'}
- **学号**：${reportForm.studentId || '—'}
- **班级**：${reportForm.className || '—'}

## 一、实验目的与环境
${reportForm.objective}

## 二、核心配置脚本摘录
\`\`\`
${reportForm.configSnippet}
\`\`\`

## 三、实训与评测验证记录
| 时间 | 项目 | 详情 | 结果 |
| --- | --- | --- | --- |
${recLines}

## 四、排障过程与心得总结
${reportForm.summary}
`;
}

function exportMarkdown() {
  const blob = new Blob([buildMarkdown()], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `网络实训报告-${todayStr}.md`;
  a.click();
  URL.revokeObjectURL(url);
  toast('已导出 Markdown 实验报告', 'ok');
}

function printReport() {
  window.print();
}

function onSelectTab(tabId) {
  navigate('quiz', tabId);
}

onMounted(() => {
  startNewQuiz();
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

.quiz-bar,
.score-card,
.q-card,
.report-card {
  border-radius: 8px;
  margin-bottom: var(--pane-gap);
}

.quiz-bar-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.score-hero {
  display: flex;
  align-items: center;
  gap: 18px;
}

.score-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--color-text-1);
  margin-bottom: 4px;
}

.question-list {
  display: flex;
  flex-direction: column;
}

.q-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-1);
  margin-bottom: 12px;
  line-height: 1.55;
}

.opt-group {
  width: 100%;
  gap: 8px;
}

.opt-row {
  padding: 8px 12px;
  border-radius: 6px;
  border: 1px solid var(--color-border-2);
  margin-right: 0;
}

.opt-row.opt-ok {
  border-color: #00B42A;
  background: rgba(0, 180, 42, 0.08);
}

.opt-row.opt-bad {
  border-color: #F53F3F;
  background: rgba(245, 63, 63, 0.08);
}

.wrong-opts {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.wrong-opt-line {
  padding: 6px 10px;
  border-radius: 6px;
  background: var(--color-fill-1);
  font-size: 13px;
}

.wrong-opt-line.ok {
  background: rgba(0, 180, 42, 0.1);
  color: #00B42A;
  font-weight: 600;
}

/* 实验报告双栏 */
.report-grid {
  padding: var(--pane-pad);
  gap: var(--pane-gap);
}

.report-form-col {
  width: 440px;
  flex-shrink: 0;
  overflow-y: auto;
}

.report-preview-col {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
}

.report-paper {
  max-width: 780px;
  margin: 0 auto;
  padding: 28px 34px;
  border-radius: 8px;
  background: var(--color-bg-2);
  border: 1px solid var(--color-border-2);
  color: var(--color-text-1);
}

.rp-h1 {
  text-align: center;
  font-size: 20px;
  margin: 0 0 18px;
  padding-bottom: 12px;
  border-bottom: 2px solid var(--color-border-2);
}

.rp-meta-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 16px;
  padding: 12px 14px;
  border-radius: 6px;
  background: var(--color-fill-1);
  margin-bottom: 18px;
  font-size: 13px;
}

.rp-h2 {
  font-size: 14.5px;
  margin: 18px 0 8px;
  color: var(--color-text-1);
}

.rp-p {
  margin: 0 0 10px;
  line-height: 1.7;
  white-space: pre-wrap;
  color: var(--color-text-2);
}

.rp-pre {
  margin: 0 0 12px;
  padding: 12px;
  border-radius: 6px;
  background: var(--term-bg);
  color: var(--term-fg);
  font-size: 12px;
  overflow-x: auto;
  line-height: 1.55;
}

.rp-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
  margin-bottom: 12px;
}

.rp-table th,
.rp-table td {
  border: 1px solid var(--color-border-2);
  padding: 6px 8px;
  text-align: left;
}

.rp-table th {
  background: var(--color-fill-2);
}

.sub-text {
  font-size: 12px;
  color: var(--color-text-3);
}
</style>
