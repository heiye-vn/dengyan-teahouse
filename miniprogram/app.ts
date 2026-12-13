import { CLOUD_ENV_ID, isCloudConfigured } from './config/env';

App({
  globalData: {
    cloudReady: false,
  },

  onLaunch() {
    if (isCloudConfigured() && typeof wx !== 'undefined' && wx.cloud) {
      try {
        wx.cloud.init({
          env: CLOUD_ENV_ID,
          traceUser: true,
        });
        this.globalData.cloudReady = true;
      } catch (err) {
        console.warn('[dengyan-teahouse] 云开发初始化失败，将保持单机可用：', err);
        this.globalData.cloudReady = false;
      }
    }
  },
});
