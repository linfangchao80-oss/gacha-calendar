"""Public CN sources. An adapter yields notices, never a client payload."""
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta
import re
from typing import Protocol

from bs4 import BeautifulSoup
from notices import Notice, POINT, instant
from transport import PublicHttp


class ScraperAdapter(Protocol):
    game: str

    def collect(self, http: PublicHttp) -> Iterable[Notice]: ...


def soup(html):
    return BeautifulSoup(html, "html.parser")


def plain(html):
    return " ".join(soup(html).stripped_strings)


def maintenance_windows(posts):
    """Only resolve 'after update' when the publisher also gave a maintenance plan."""
    plans = {}
    pattern = POINT + r"\s*开始[，,]?\s*预计(?:需要)?\s*(\d{1,2})个?小时"
    for post, body in posts:
        if not re.search("维护预告|版本更新说明|更新公告", post["sTitle"]):
            continue
        match = re.search(pattern, body)
        if match and match[1]:
            begin = instant(*match.groups()[:6])
            finish = begin + timedelta(hours=int(match[7]))
            plans[begin.date()] = (begin, finish, post)
    return plans


def resolve_update(text, plans):
    estimated = False

    def replace(match):
        nonlocal estimated
        date = datetime.strptime(match[1].replace("-", "/"), "%Y/%m/%d").date()
        if date in plans:
            estimated = True
            return plans[date][1].strftime("%Y/%m/%d %H:%M")
        return match[0]

    text = re.sub(r"(\d{4}[/-]\d{1,2}[/-]\d{1,2})\s*(?:\d+\.\d+)?版本更新后", replace, text)
    return text, ("开始时间按同日官方预计维护时长推算，以实际开服为准。" if estimated else "")


@dataclass(frozen=True)
class MiHoYo:
    game: str
    app: str
    channel: int
    link: str

    def collect(self, http):
        host = "api-takumi-static" if self.game == "zzz" else "act-api-takumi-static"
        url = (f"https://{host}.mihoyo.com/content_v2_user/app/{self.app}/getContentList"
               f"?iChanId={self.channel}&iPage=1&iPageSize=30&sLangKey=zh-cn")
        posts = [(r, plain(r["sContent"])) for r in http.json(url)["list"] if r.get("sContent")]
        plans = maintenance_windows(posts)
        for begin, finish, post in plans.values():
            ref = post["iInfoId"]
            yield Notice(f"official-{ref}", "版本更新维护", "maintenance",
                         f"{begin:%Y/%m/%d %H:%M}~{finish:%Y/%m/%d %H:%M}",
                         self.link.format(ref), begin.year, "预计维护时间，以官方实际开服为准。")
        for post, body in posts:
            title = post["sTitle"].strip()
            ref = post["iInfoId"]
            year = int(post["dtStartTime"][:4])
            if re.search("公示|版本更新说明|更新公告|封禁|超话|征集|激励计划|音乐活动|问卷|问题修复", title):
                continue
            if re.search("维护预告|维护通知", title):
                if not any(r["iInfoId"] == ref for _, _, r in plans.values()):
                    # Never parse an unrelated pre-download/reward window as maintenance.
                    m = re.search(r"维护时间[】〓：:\s]*([^\n]{1,65})", body)
                    yield Notice(f"official-{ref}", title, "maintenance", m[1] if m else "",
                                 self.link.format(ref), year, "预计维护时间，以实际开服为准。")
                continue
            if re.search("前瞻特别节目", title):
                kind = "livestream"
            elif re.search("活动祈愿预告|活动跃迁|调频说明|补给", title):
                kind = "gacha"
            elif re.search("商店上新|兑换商店", title):
                kind = "shop"
            elif re.search("活动|无名勋礼|限时开放|限时返场|登录领", title) or "【开放时间】" in body:
                kind = "event"
            else:
                continue
            body, note = resolve_update(body, plans)
            if kind == "gacha" and self.game == "hsr":
                body = " ".join(re.findall(r"跃迁时间为\s*([^。]+)", body)) or body
            yield Notice(f"official-{ref}", title, kind, body, self.link.format(ref), year, note)


class GunsGirl:
    game = "ggz"
    base = "https://www.benghuai.com/news/"

    def collect(self, http):
        data = http.json(self.base + "getNotice", success=1)
        for channel, kind in (("event", "event"), ("gach", "gacha")):
            for item in data[channel][:4]:
                if "问卷" in item["title"]:
                    continue
                key = str(int(item["id"]))
                detail = http.json(self.base + "getNoticeByID?id=" + key, success=1)
                if str(detail["id"]) != key:
                    raise ValueError("notice ID mismatch")
                yield Notice("official-" + key, detail["title"].strip(), kind, plain(detail["text"]),
                             self.base + "?para=1_" + key, int(item["time"][:4]))


class TearsOfThemis:
    game = "tot"

    def collect(self, http):
        page = soup(http.text("https://www.taptap.cn/app/172095/topic?type=official"))
        for link in page.select('a[href^="/moment/"]'):
            heading = link.select_one('[itemprop="name"]')
            summary = link.select_one('[itemprop="text"]')
            if not heading or not summary:
                continue
            title = heading.get_text(strip=True)
            text = summary.get_text(" ", strip=True)
            year = re.search(r"(20\d\d)年", text)
            key = re.match(r"/moment/(\d+)", link["href"])
            if not key or not year:
                continue
            if re.search("思绪【|永久上线|联动PV|活动PV", title) and "女神之影" not in title:
                continue
            if not re.search("限时|活动|女神之影|维护", title):
                continue
            kind = "gacha" if "女神之影" in title else "event"
            if "维护" in title:
                kind = "maintenance"
            yield Notice("tap-" + key[1], title, kind, text, "https://www.taptap.cn/moment/" + key[1],
                         int(year[1]), "预计维护时间。" if kind == "maintenance" else "")


def links(page, selector, prefix):
    unique = {}
    for a in page.select(selector):
        path = a.get("href", "")
        if path.startswith(prefix) and a.has_attr("title"):
            unique[path] = a["title"]
    return unique


class Mooncell:
    game = "fgo_cn"
    base = "https://fgo.wiki"

    def collect(self, http):
        page = soup(http.text(self.base + "/w/首页"))
        for section, kind in (("events", "event"), ("summons", "gacha")):
            items = links(page, f"#home-{section}-container-cn a[title]", "/w/")
            for path, title in list(items.items())[:10]:
                url = self.base + path
                html = http.text(url)
                page_id = re.search(r'"wgArticleId":\s*(\d+)', html)
                if not page_id:
                    continue
                detail = soup(html).select_one(".mw-parser-output")
                body = " ".join(detail.stripped_strings)
                # Never fall through into the JP infobox when the CN end is missing.
                cn = re.search(r"国服信息\s*[（(]使用北京时间[)）](.*?)(?:公告链接|日服信息|开放时长|目录|$)", body, re.S)
                if not cn:
                    continue
                text = re.sub(r"[（(]周[^）)]*[）)]", "", cn[1]).replace("结束时间", "~")
                yield Notice("moon-" + page_id[1], title, kind, text, url, 0)


class AzurLane:
    game = "azurlane_cn"
    base = "https://wiki.biligame.com"

    def collect(self, http):
        page = soup(http.text(self.base + "/blhx/首页"))
        entries = links(page, 'a[title$="港区改建"]', "/blhx/")
        for path, title in list(entries.items())[:3]:
            day = re.match(r"(\d{4})年(\d+)月(\d+)日", title)
            if not day:
                continue
            url = self.base + path
            main = soup(http.text(url)).select_one(".mw-parser-output")
            body = re.sub(r"\s+", "", "".join(main.stripped_strings))
            yield from self.sections(day, body, url)

    def sections(self, day, body, url):
        year = int(day[1])
        key = f"blhx-{year}{int(day[2]):02}{int(day[3]):02}"
        plan = re.search(r"司令部将于(\d+月\d+日\d+:\d+)[~～至-](\d+:\d+)", body)
        if plan:
            yield Notice(key, "港区改建", "maintenance", f"{plan[1]}~{plan[2]}", url, year,
                         "预计维护时间，以实际开服为准。")
        pattern = (r"(?:开启限时(?:大型)?活动「([^」]{1,48})」[，,]?活动时间[:：]?|"
                   r"(兑换开放时间)[:：]?)(\d{4}年\d+月\d+日(?:维护后|\d+:\d+)[~～至-]"
                   r"\d{4}年\d+月\d+日(?:维护|\d+:\d+))")
        # Associate exchange windows with the main activity in the same notice.
        main_title = None
        for ordinal, match in enumerate(re.finditer(pattern, body), 1):
            title, shop, text = match.groups()
            main_title = main_title or title
            if not title:
                title = (main_title or "港区活动") + " · 商店兑换"
            note = ""
            if plan and "维护后" in text and text.split("维护后")[0] == day[0]:
                text = text.replace("维护后", plan[2])
                note = "开始时间按当日预计维护结束时间推算，以实际开服为准。"
            # Section numbers are stable within the published maintenance log.
            section = re.search(r"(\d+)[.、．][^0-9]{0,10}$", body[max(0, match.start()-16):match.start()])
            suffix = "exchange" if shop else (section[1] if section else f"entry{ordinal}")
            yield Notice(key + "-" + suffix, title, "shop" if shop else "event", text, url, year, note)


ADAPTERS: tuple[ScraperAdapter, ...] = (
    MiHoYo("genshin", "16471662a82d418a", 719, "https://ys.mihoyo.com/main/news/detail/{}"),
    MiHoYo("hsr", "1963de8dc19e461c", 255, "https://sr.mihoyo.com/news/{}"),
    MiHoYo("zzz", "706fd13a87294881", 273, "https://zzz.mihoyo.com/news/{}"),
    MiHoYo("hi3", "b9d5f96cd69047eb", 693, "https://bh3.mihoyo.com/news/694/{}"),
    TearsOfThemis(), GunsGirl(), Mooncell(), AzurLane(),
)
