# EngWiki · 영어 발음 위키

강세·연음·스톱 T를 문장 카드로 익히는 영어 발음 학습 웹앱입니다. iPhone Safari와 데스크톱에서
실행하는 서버 없는 정적 앱이며, 홈 화면에 추가하면 앱처럼 전체 화면으로 열리고 한 번 연 뒤에는
인터넷 없이도 열립니다.

**실행 (배포 예정 주소, 아직 배포 전):** https://soonhakahn.github.io/engwiki/

## 기능
- 학습 카드 6문장: 강세·연음 표시, 한글 발음, US/UK IPA, 뜻·한글 발음 가리기, 검색, 완료·북마크.
- 듣기 / 느리게 / 3회 섀도잉, 단어별 듣기. US·UK 신경망 녹음 58개를 재생하고, 녹음이 없는 문장은
  브라우저 음성으로 읽습니다.
- 발음 위키 8개 규칙, 원본 자료, 발음 규칙 퀴즈 16문제와 회상 플래시카드.
- 학습 기록은 기기 브라우저에만 저장됩니다(서버로 보내지 않음). 백업 탭에서 JSON으로 내보내고
  가져오며, 아이폰 앱 EngWiki의 백업과 같은 `progress` 모양이라 서로 옮길 수 있습니다.

## iPhone 홈 화면에 추가
1. Safari로 위 주소를 엽니다.
2. 공유 → 홈 화면에 추가 → "웹 앱으로 열기"가 켜진 채로 추가.
3. Safari와 홈 화면 앱은 저장소가 따로라 학습 기록이 서로 보이지 않습니다. 옮길 때는 백업 탭을 씁니다.

## 로컬 실행
```sh
python3 -m http.server 4173
```
http://localhost:4173/ 을 엽니다. 서비스 워커(오프라인)는 https 또는 localhost에서만 동작합니다.

## 자료 갱신 (제작자 전용)
학습 자료와 녹음의 원본은 아이폰 앱 EngWiki(`pickle-claude-bridge/apps/EngWiki`)에 있습니다.
```sh
python3 tools/sync.py --source /absolute/path/to/pickle-claude-bridge/apps/EngWiki
```
`data/engwiki.json`, `audio/`, `icons/`를 다시 만들고 오프라인 목록(`precache.json`)과 `sw.js`의
버전을 바꿉니다. 화면 코드(`index.html`, `app.js`, `style.css`)만 고쳤다면 `python3 tools/sync.py`만
실행합니다. 버전이 바뀌어야 이미 설치된 홈 화면 앱이 새 버전을 받습니다.

## 출처와 배포
- 학습 문장과 해설은 영상 「성인 혼자서 영어가 한국어처럼 터지는 원리 40가지 모음」에서 발췌·정리한
  자료(`data/engwiki.json`의 `sources`)입니다.
- 녹음은 Microsoft Edge의 신경망 음성(en-US-AvaNeural, en-GB-HollieNeural)으로 만든 파일입니다.
- 외부 라이브러리·분석 도구·API 키가 없습니다. 링크(YouGlish, Cambridge, Merriam-Webster)는 누를 때만
  새 탭으로 엽니다.
- GitHub Pages는 `main` 루트에서 배포합니다(`.nojekyll`).
