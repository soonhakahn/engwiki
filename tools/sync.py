"""아이폰 앱 EngWiki의 학습 자료와 녹음을 이 저장소 루트(GitHub Pages가 그대로 보여 주는 곳)로 옮깁니다.

학습 자료나 녹음을 바꾼 뒤 한 번 실행합니다. 추가 설치가 필요 없습니다(맥의 sips로 아이콘을 만듭니다).

    python3 tools/sync.py --source /path/to/pickle-claude-bridge/apps/EngWiki

--source 없이 실행하면 자료는 그대로 두고 오프라인 목록과 버전만 다시 만듭니다
(index.html·app.js·style.css만 고쳤을 때).
"""
import argparse
import hashlib
import json
import pathlib
import re
import shutil
import subprocess

ROOT = pathlib.Path(__file__).resolve().parent.parent
# 사이트가 아닌 파일. 오프라인 목록에 넣지 않습니다.
NOT_SITE = {"tools", "README.md", "sw.js", "precache.json"}


def clip_name(accent: str, text: str, slow: bool) -> str:
    """apps/EngWiki/tools/make_audio.py, Speaker.swift와 같은 규칙."""
    key = f"{accent}{'-slow' if slow else ''}|{text.strip()}"
    return "tts-" + hashlib.sha256(key.encode("utf-8")).hexdigest()[:16] + ".mp3"


def copy_from(ios: pathlib.Path):
    data_file = ios / "Core/Sources/EngWikiCore/Resources/engwiki.json"
    audio = ios / "App/Audio"
    icon = ios / "App/Assets.xcassets/AppIcon.appiconset/AppIcon.png"
    for p in (data_file, audio, icon):
        if not p.exists():
            raise SystemExit(f"찾을 수 없습니다: {p}")

    (ROOT / "data").mkdir(exist_ok=True)
    shutil.copyfile(data_file, ROOT / "data/engwiki.json")

    # 녹음: 앱에 들어 있는 파일만 옮기고, 문장 → 파일 이름 목록을 만듭니다.
    data = json.loads(data_file.read_text(encoding="utf-8"))
    texts = {e["english"].strip() for e in data["expressions"]}
    texts |= {w["text"].strip() for e in data["expressions"] for w in e.get("words", [])}
    out = ROOT / "audio"
    out.mkdir(exist_ok=True)
    for old in out.glob("tts-*.mp3"):
        old.unlink()
    index = {}
    for accent in ("us", "uk"):
        for t in sorted(texts):
            for slow in (False, True):
                name = clip_name(accent, t, slow)
                if (audio / name).exists():
                    shutil.copyfile(audio / name, out / name)
                    index[f"{accent}{'-slow' if slow else ''}|{t}"] = name
    (out / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1), encoding="utf-8")

    (ROOT / "icons").mkdir(exist_ok=True)
    for size in (180, 192, 512):
        subprocess.run(["sips", "-z", str(size), str(size), str(icon), "--out", str(ROOT / f"icons/icon-{size}.png")],
                       check=True, capture_output=True)
    return len(index)


def stamp():
    """오프라인 목록과 버전. 내용이 바뀌면 버전이 바뀌어 홈 화면 앱도 새로 받습니다."""
    files = sorted(p.relative_to(ROOT).as_posix() for p in ROOT.rglob("*")
                   if p.is_file()
                   and not any(part.startswith(".") for part in p.relative_to(ROOT).parts)
                   and p.relative_to(ROOT).parts[0] not in NOT_SITE)
    digest = hashlib.sha256()
    for f in files:
        digest.update(f.encode()); digest.update((ROOT / f).read_bytes())
    version = digest.hexdigest()[:12]
    (ROOT / "precache.json").write_text(json.dumps({"version": version, "files": ["./"] + files}, indent=1))
    sw = ROOT / "sw.js"
    sw.write_text(re.sub(r'^const VERSION = ".*";$', f'const VERSION = "{version}";', sw.read_text(encoding="utf-8"),
                         count=1, flags=re.M), encoding="utf-8")
    return files, version


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", type=pathlib.Path, help="아이폰 앱 폴더 (pickle-claude-bridge/apps/EngWiki)")
    args = ap.parse_args()
    clips = copy_from(args.source.expanduser().resolve()) if args.source else None
    files, version = stamp()
    note = f"녹음 {clips}개, " if clips is not None else ""
    print(f"{note}오프라인 파일 {len(files)}개, 버전 {version}")


if __name__ == "__main__":
    main()
