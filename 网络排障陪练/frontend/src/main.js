import { createApp } from 'vue';
import '@arco-design/web-vue/dist/arco.css';
import '@vue-flow/core/dist/style.css';
import '@vue-flow/core/dist/theme-default.css';
import '@vue-flow/controls/dist/style.css';
import '@vue-flow/minimap/dist/style.css';
import './styles/base.css';
import App from './App.vue';
import { registerArco } from './arco-setup';

const app = createApp(App);
registerArco(app);
app.mount('#app');
