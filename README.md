# 班級點名簿

給教師操作的班級出缺席系統。首頁顯示台灣當日日期、出席概況與全班名單。每位學生可選「出席、遲到、請假、未知」。選「請假」後，可以在同一列選擇病假、事假、公假或喪假。點名完成率以已選擇出席、遲到或請假的人數除以班級人數計算。

「新增學生」可快速新增一位學生。「學生名單」可連續新增或移除學生，並可重用已空出的座號。「一鍵出席」會把今日全班設為出席並清除假別，也包含目前被搜尋或篩選隱藏的學生。每天以 `Asia/Taipei` 時區切換，新的日期預設為「未知」。以前的點名保留在 Firestore。

從「查詢日期」選擇過去的日期，可查閱當日的出席概況、每位學生的點名狀態和假別。查詢頁僅供檢視，按「回到今天」即可繼續點名。儲存點名時會保留當日名單，後續增減學生或重用座號也能查到原有紀錄。舊資料若只有個別點名紀錄，查詢頁會顯示當時實際儲存的學生。

## 在本機試用

在專案目錄執行以下指令，再開啟 <http://localhost:8080>。

```sh
python3 -m http.server 8080 --directory public
```

預設載入 30 位示範學生和一份示範點名。操作結果只儲存在目前的瀏覽器。示範資料與 Firebase 名單各自獨立。

## 連接 Firebase 與部署

1. 在 [Firebase Console](https://console.firebase.google.com/) 建立或選擇專案，註冊網頁應用程式。把 Firebase 提供的網頁設定物件填入 [public/firebase-config.js](public/firebase-config.js)，取代 `null`。[Firebase Web SDK 設定](https://firebase.google.com/docs/web/setup)
2. 在 Authentication 啟用「電子郵件/密碼」，並在「使用者」頁籤建立一個教師帳號。第一次使用時，以這個帳號登入並新增班級學生。[Firebase 電子郵件與密碼登入](https://firebase.google.com/docs/auth/web/password-auth)
3. 在同一個專案建立預設 Cloud Firestore 資料庫。
4. 安裝 Firebase CLI 並登入，將指令中的 `YOUR_PROJECT_ID` 換成專案 ID。部署完成後，CLI 會顯示 Hosting 網址。[Firebase Hosting 快速入門](https://firebase.google.com/docs/hosting/quickstart)

```sh
npm install -g firebase-tools
firebase login
firebase deploy --only firestore:rules,hosting --project YOUR_PROJECT_ID
```

Cloud Firestore 名單以教師帳號 UID 隔離，每日點名以日期及學生 ID 儲存。移除學生後，既有點名紀錄仍保留。座號重用時，系統會給新學生新的 ID。
