import logging
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import make_msgid
from html import escape
from pathlib import Path

from fastapi import HTTPException

from app.config import Settings

TEMPLATES = Path(__file__).resolve().parents[1] / "templates"
TEMPLATE = (TEMPLATES / "verification.html").read_text(encoding="utf-8")
AVATAR = (TEMPLATES / "avatar.png").read_bytes()


def verification_message(
    sender: str, address: str, purpose: str, code: str
) -> EmailMessage:
    if purpose == "register":
        action = "注册账号"
        greeting = "初次见面，送你一朵小花！"
        prompt = "在注册页填好验证码，就来听我唱歌吧 ♪"
    else:
        action = "重置密码"
        greeting = "欢迎回来，等你好久啦！"
        prompt = "在找回密码页面填好验证码，就能设置新密码啦。"
    validity = "10 分钟内有效，仅可使用一次"
    caution = "请勿把验证码告诉任何人。\n如果不是你本人操作，请忽略这封邮件。"
    message = EmailMessage()
    message["From"] = sender
    message["To"] = address
    message["Subject"] = f"花咲浓Official · {action}验证码"
    message.set_content(
        f"花咲浓Official ✿ {greeting}\n{prompt}\n\n"
        f"{action}验证码：{code}\n{validity}\n\n{caution}\n"
    )
    avatar_id = make_msgid(domain="hanasakinou.local")
    html = TEMPLATE.format(
        avatar=avatar_id[1:-1],
        greeting=greeting,
        prompt=prompt,
        action=action,
        code=escape(code),
        validity=validity,
        caution=caution.replace("\n", "<br>"),
    )
    message.add_alternative(html, subtype="html")
    message.get_body(preferencelist=("html",)).add_related(
        AVATAR, maintype="image", subtype="png", cid=avatar_id, disposition="inline"
    )
    return message


def deliver(settings: Settings, address: str, purpose: str, code: str) -> None:
    _send(settings, verification_message(settings.mail_from, address, purpose, code))


def send_review(settings: Settings, address: str, title: str, result: str, reason: str) -> None:
    """审核已提交，发信失败不能让管理员重复执行审核。"""
    message = EmailMessage()
    message["From"] = settings.mail_from
    message["To"] = address
    message["Subject"] = f"花咲浓Official · 小游戏{result}"
    note = f"\n\n管理员说明\n{reason}" if reason else ""
    footer = "登录花咲浓官网，进入「小游戏」里的「我的投稿」可以查看和管理作品。"
    message.set_content(f"你好，\n\n你的小游戏《{title}》有了新的审核结果。\n{result}。{note}\n\n{footer}\n")
    comment = f'<p style="white-space:pre-wrap">管理员说明<br>{escape(reason)}</p>' if reason else ""
    message.add_alternative(
        '<div lang="zh-CN" style="max-width:480px;margin:auto;padding:24px;color:#432f40;'
        'font:16px/1.8 sans-serif;overflow-wrap:anywhere;background:#fff6fa;border-radius:20px">'
        '<strong style="color:#884161">花咲浓Official · 小游戏投稿</strong>'
        f'<h2 style="font-size:20px">{escape(result)}</h2>'
        f'<p>你的作品《{escape(title)}》</p>{comment}'
        f'<p style="color:#625567;font-size:14px">{footer}</p></div>',
        subtype="html",
    )
    try:
        _send(settings, message)
    except HTTPException as exc:
        logging.getLogger("uvicorn.error").warning("game_review_mail_failed status=%s", exc.status_code)


def _send(settings: Settings, message: EmailMessage) -> None:
    if not settings.smtp_host or not settings.mail_from:
        raise HTTPException(503, "站点暂未配置发信服务，请联系管理员")
    context = ssl.create_default_context()
    try:
        if settings.smtp_security == "ssl":
            connection = smtplib.SMTP_SSL(
                settings.smtp_host, settings.smtp_port, timeout=5, context=context
            )
        else:
            connection = smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=5)
        with connection as server:
            if settings.smtp_security == "starttls":
                server.starttls(context=context)
            if settings.smtp_user:
                server.login(
                    settings.smtp_user, settings.smtp_password.get_secret_value()
                )
            server.send_message(message)
    except (OSError, smtplib.SMTPException) as exc:
        raise HTTPException(503, "邮件暂时无法发送，请稍后再试") from exc
