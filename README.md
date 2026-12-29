# 江苏7位数统计预测 V10

Windows 与 iPhone 共用的 PWA。官网开奖历史由 GitHub Actions 每小时第7、27、47分钟抓取，成功后提交并在同一工作流部署 GitHub Pages，避免机器人提交无法触发 push 工作流的问题。

## 使用

网址：https://jxsuenhuen.github.io/jiangsu-7-cai-predictor/

Windows：Edge / Chrome 打开网址，浏览器菜单中安装应用。iPhone：Safari 打开网址 → 分享 → 添加到主屏幕。

GitHub 仓库 Settings → Pages → Source 应选择 GitHub Actions。如工作流失败，在 Actions 查看错误；历史数据不因抓取失败而清空。

## 数据真实性

官网完整下载：https://api.js-lottery.com/lottery/downSevenData

官网近期含日期列表：https://api.js-lottery.com/wfzq/seven/data

当前官网可下载4768期（03060—26171），号码已与下载逐条对照，并修正旧数据6期。保留旧版346期更早记录，标明旧版未核验。不能把这部分称为官方全量数据。官网号码下载没有日期，早期日期保留旧版，未逐期核验。同步状态与覆盖范围见 data-status.json。官方覆盖范围内同一期号码以官网为准。

统计模型使用每位历史频率和近期加权频率。模型权重不是开奖概率，没有可靠证据证明能提高命中率。回测以每期首次点击预测的记录为准；个人核奖按最长连续同位 2 到 7 位对应五等奖至特等奖，每注只算最高奖。预计期号、日期未处理所有休市，须以官网为准。

## 个人记录同步

[首页](https://jxsuenhuen.github.io/jiangsu-7-cai-predictor/) 和 [正式版](https://jxsuenhuen.github.io/jiangsu-7-cai-predictor/final/) 共用“个人记录同步”。可直接使用已有的大乐透云同步应用账号，也可注册。未登录时仍可本机保存。激活码不参与同步。

1. 在原来保存记录的浏览器或主屏幕应用里登录。确认邮箱归属后点“合并本机记录”。每个存有旧记录的设备或浏览器都需要单独合并一次。合并前请保留原应用和网站数据。
2. 看到“已同步”后，在另一台设备使用同一账号登录即可恢复。打开页面、回到前台、恢复联网及前台每两分钟会核对云端。可点“立即同步”重试。应用完全关闭时不会上传本机待传记录。
3. 旧数据原件保留在本机。已合并的旧记录在对应账号下显示。退出仅退出本机的七位数会话，离线缓存和未上传内容仍留在该设备。请在个人设备上使用。

个人数据只包括首页每期首注及候选号码、正式版个人手动封存、手录开奖及其原有时间。按账号、类型、期号去重。服务器先收到的记录优先，本机不同版本可导出为冲突备份。手录结果仅在首页预览，正式版使用公开开奖。核奖及统计由各端按同一份官网数据重算，导入或补传的记录不能作为事前盲测证据。两套自动封存、四算法实验及开奖历史仍单独读取 GitHub。

### 同步维护

- `db/js7-personal.sql` 是已部署的表结构参考。按账号实行行级权限，登录客户端只能读本人记录及追加有限字段。只在专用表上运行 `tests/js7-rls.sql` 复核，测试使用模拟身份并回滚。网站构建不包含 SQL。
- 浏览器只用 Supabase 的 publishable key。会话使用独立的 `js7-auth-v1` 存储键。登录组件已随站点打包，重建时在仓库根目录运行 `npm --prefix sync-client ci --ignore-scripts` 和 `npm --prefix sync-client run build`。
- 运行 `node --test tests/test_js7_sync.cjs` 验证判奖、首次合并、账号切换、并发争用、网络中断和回读校验。

## 验证与维护

运行 `python update_history.py` 更新官网数据；`python -m unittest discover -s tests` 校验；`node --check app.js` 检查语法；`python build.py` 生成部署目录。抓取只需Python标准库。初始历史保留在仓库，不依赖第三方接口。

GitHub 定时任务可能延迟，非实时开奖接口。网页每5分钟及回到前台时刷新已发布的数据；手动刷新不能触发后台抓取。push、定时及手动运行统一走同步→测试→提交→部署，避免旧快照覆盖新部署。
