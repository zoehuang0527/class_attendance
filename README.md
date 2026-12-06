# 班級點名簿

給教師操作的班級出缺席系統。首頁顯示台灣當日日期、出席概況與全班名單。每位學生可選「出席、遲到、請假、未知」。選「請假」後，可以在同一列選擇病假、事假、公假或喪假。點名完成率以已選擇出席、遲到或請假的人數除以班級人數計算。

「新增學生」可快速新增一位學生。「學生名單」可連續新增或移除學生，並可重用已空出的座號。每天以 `Asia/Taipei` 時區切換，新的日期預設為「未知」。以前的點名保留在 Firestore。

「一鍵出席」預設將今日名單中「未知」的學生設為出席，搜尋或篩選不影響更新範圍。若已有請假或遲到，可選「只更新未知」或明確確認覆蓋。使用「復原一鍵出席」可在目前頁面還原最近一次批次更新，後續手動修改的紀錄會保留。選擇請假後，須選好假別並儲存，或取消這次請假登記，才能繼續操作。當日已有的空白假別需先補填。

從「查詢日期」選擇過去的日期，可查閱當日的出席概況、每位學生的點名狀態和假別。查詢頁僅供檢視，按「回到今天」即可繼續點名。儲存點名時會保留當日名單，後續增減學生或重用座號也能查到原有紀錄。舊資料若只有個別點名紀錄，查詢頁會顯示當時實際儲存的學生。

## 在本機試用

在專案目錄執行以下指令，再開啟 <http://localhost:8080>。

```sh
python3 -m http.server 8080 --directory public
```

本機會沿用 `public/firebase-config.js` 指定的 Firebase 專案。若要使用示範模式，可在本機暫時將檔案中的設定設為 `null`，再載入 30 位示範學生。示範操作只儲存在目前的瀏覽器。

## Firebase 網站與部署

本站連接獨立專案 `class-attendance-zoe-20261205`。首次使用前，請在 [Firebase Authentication 的使用者頁籤](https://console.firebase.google.com/project/class-attendance-zoe-20261205/authentication/users) 建立教師帳號，再用該帳號登入 [班級點名簿](https://class-attendance-zoe-20261205.web.app)。[Firebase 電子郵件與密碼登入](https://firebase.google.com/docs/auth/web/password-auth)

要重新部署，請安裝 Firebase CLI 並登入。部署指令會套用電子郵件與密碼登入設定、Cloud Firestore 規則和網站檔案。[Firebase Hosting 快速入門](https://firebase.google.com/docs/hosting/quickstart)

```sh
npm install -g firebase-tools
firebase login
firebase deploy --only auth,firestore:rules,hosting --project class-attendance-zoe-20261205
```

Cloud Firestore 名單以教師帳號 UID 隔離，每日點名以日期及學生 ID 儲存。移除學生後，既有點名紀錄仍保留。座號重用時，系統會給新學生新的 ID。
