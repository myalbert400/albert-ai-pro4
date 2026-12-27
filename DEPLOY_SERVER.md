# Albert AI Pro — ሰርቨር ላይ መጫን (ዶሜይን ሳያስፈልግ)

## ያስፈልግሃል
- Node.js 22 LTS (በኮምፒውተር ላይ ለWindows setup)
- VPS፦ Ubuntu 22.04 ወይም 24.04፣ ቢያንስ 2 GB RAM
- Gemini API ቁልፍ
- ሰርቨሩ ላይ ወደቦች 22፣ 80 እና 443 ክፍት (firewall)

## ደረጃዎች
1. Docker ጫን (አንድ ጊዜ)፦ `curl -fsSL https://get.docker.com | sh`
2. ዚፑን ወደ ሰርቨሩ ላክ፦ `scp albert-ai-pro-4_0_1-rc73-final-audited.zip root@SERVER_IP:~`
3. ሰርቨር ላይ፦ `apt install -y unzip && unzip albert-ai-pro-4_0_1-rc73-final-audited.zip && cd rc39-work`
4. `./deploy.sh` አስኬድ። የሚጠይቅህ፦ Gemini ቁልፍ፣ የባለቤት ኢሜይል፣ የባለቤት የይለፍ ቃል (12+ ፊደላት)፣ እና የሰርቨር IP (አውቶማቲክ ያገኛል)።
5. በብራውዘር `https://SERVER_IP` ክፈት።

## IP ብቻ ሲሆን (ዶሜይን ከሌለ)
HTTPS የራስ-ፈራሚ (self-signed) ሰርተፍኬት ይጠቀማል፤ ብራውዘሩ አንድ ጊዜ ማስጠንቀቂያ ያሳያል። "Advanced" ከዚያ "Continue" ምረጥ። መግባት ይሰራል፤ ምክንያቱም ግንኙነቱ HTTPS ነው።

ነጻ ዶሜይን ከፈለግህ DuckDNS ወይም `SERVER_IP.sslip.io` (ለምሳሌ `203.0.113.5.sslip.io`) ተጠቀም። በ`.env` ውስጥ `SITE_ADDRESS`ን ወደዚያ ቀይር፣ `Caddyfile` ሰርዝ፣ እና `./deploy.sh` እንደገና አስኬድ፤ እውነተኛ ሰርተፍኬት ያገኛል።

## ጥገና
- ሎግ፦ `docker compose logs -f app`
- ዳግም ማስጀመር፦ `docker compose restart`
- ባክአፕ፦ `./backup.sh` (በየቀኑ በcron እንዲሄድ አድርግ፣ ከዚያ `backups/` ወደ ሌላ ቦታ ቅዳ)
- ማዘመን፦ አዲሱን ፋይሎች ቅዳ፣ `docker compose up -d --build`

## ማስታወሻ
ይህ የልማት ስሪት ነው፤ ለምርት አልተረጋገጠም። ከመጠቀምህ በፊት መግባት፣ ውይይት፣ ፋይል መጫን እና (ከፈለግህ) ቪዲዮ ሞክር። ሌሎች ሰዎች እንዲመዘገቡ ክፍት መሆኑን አረጋግጥ።
