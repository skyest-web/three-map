/**
 * main.js —— 独立工程入口
 *
 * 只做一件事：把新地图舞台挂到 #app 上。
 * 不引路由、不引状态库 —— 这个工程只承载「地图本身的交互与动效」。
 */
import { createApp } from "vue";

import "./styles/variables.less";
import "./styles/index.css";
import App from "./App.vue";

createApp(App).mount("#app");
