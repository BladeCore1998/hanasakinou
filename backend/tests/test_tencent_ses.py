import json
import re
from pathlib import Path

import pytest
from fastapi import HTTPException
from tencentcloud.common.exception.tencent_cloud_sdk_exception import TencentCloudSDKException
from tencentcloud.ses.v20201002.ses_client import SesClient

from app.config import Settings
from app.services import mail
from tests.conftest import API

SENDER = "noreply@mail.example.com"
RECIPIENT = "author@example.com"


@pytest.fixture
def settings(monkeypatch):
    def no_smtp(*args):
        pytest.fail("腾讯云模式不允许使用 SMTP")

    monkeypatch.setattr(mail, "_send", no_smtp)
    return Settings(
        _env_file=None, mail_provider="tencent_ses", mail_from=SENDER,
        ses_secret_id="test-id", ses_secret_key="test-secret", ses_region="ap-hongkong",
        ses_code_template_id=101, ses_review_template_id=102, smtp_host="smtp.example.invalid",
    )


@pytest.fixture
def sent(monkeypatch):
    # 走官方 SDK 的 SendEmail 序列化与响应解析，只拦截实际网络调用。
    requests = []

    def capture(self, action, params, headers):
        assert action == "SendEmail" and self.region == "ap-hongkong"
        assert self.profile.httpProfile.reqTimeout == 5
        assert params["Destination"] == [RECIPIENT]
        assert params["FromEmailAddress"] == f"花咲浓Official <{SENDER}>"
        assert params["TriggerType"] == 1
        assert "Simple" not in params
        requests.append(params)
        return '{"Response":{"MessageId":"test-message","RequestId":"test-request"}}'

    monkeypatch.setattr(SesClient, "call", capture)
    return requests


@pytest.mark.parametrize("purpose, action", [
    ("register", "注册账号"), ("reset", "重置密码"), ("bind", "绑定邮箱"),
])
def test_code(settings, sent, purpose, action):
    mail.deliver(settings, RECIPIENT, purpose, "0037")
    message, = sent
    assert action in message["Subject"] and "0037" not in message["Subject"]
    assert message["Template"]["TemplateID"] == 101
    assert json.loads(message["Template"]["TemplateData"]) == {"code": "0037"}


@pytest.mark.parametrize("result", [
    "审核通过，作品已上线", "作品已重新上线", "投稿已退回", "下架申请已通过，作品已下架",
    "管理员已下架作品", "下架申请未通过，作品仍在线",
])
def test_review(settings, sent, result):
    mail.send_review(settings, RECIPIENT, "<花灯>", result, "说明 & 建议\n第二行")
    message, = sent
    assert result in message["Subject"] and message["Template"]["TemplateID"] == 102
    text = json.loads(message["Template"]["TemplateData"])["review"]
    assert f"《&lt;花灯&gt;》{result}" in text and "说明 &amp; 建议\n第二行" in text
    assert ("退回原因" if result == "投稿已退回" else "管理员说明") in text


def test_review_limits_and_optional_note(settings, sent):
    mail.send_review(settings, RECIPIENT, "花灯", "审核通过，作品已上线", "")
    mail.send_review(settings, RECIPIENT, "花" * 60, "投稿已退回", "&🌸" * 100)
    first, long = (item["Template"]["TemplateData"] for item in sent)
    assert json.loads(first)["review"] == "《花灯》审核通过，作品已上线。"
    assert len(long.encode()) <= 800 and json.loads(long)["review"].endswith("…")
    assert "花" * 60 in long and "投稿已退回" in long


def test_failure_is_sanitized_and_review_does_not_raise(settings, monkeypatch, caplog):
    def fail(*args, **kwargs):
        raise TencentCloudSDKException("FailedOperation.InvalidTemplateID",
                                       f"{RECIPIENT} test-secret 0037", "request-xyz")

    monkeypatch.setattr(SesClient, "call", fail)
    with pytest.raises(HTTPException) as error:
        mail.deliver(settings, RECIPIENT, "reset", "0037")
    assert error.value.status_code == 503
    mail.send_review(settings, RECIPIENT, "花灯", "投稿已退回", "private reason")
    assert "FailedOperation.InvalidTemplateID" in caplog.text and "request-xyz" in caplog.text
    assert "game_review_mail_failed" in caplog.text
    for private in [RECIPIENT, "test-secret", "0037", "private reason"]:
        assert private not in caplog.text + error.value.detail


def test_missing_review_template_does_not_break_codes(settings, sent, caplog):
    settings.ses_review_template_id = 0
    mail.send_review(settings, RECIPIENT, "花灯", "作品已重新上线", "")
    assert not sent and "MissingConfiguration" in caplog.text
    mail.deliver(settings, RECIPIENT, "register", "0037")
    assert len(sent) == 1


def test_api_outage_only_allows_registration_fallback(client, settings, monkeypatch):
    original = client.app.state.settings
    for field in ("mail_provider", "mail_from", "ses_secret_id", "ses_secret_key", "ses_code_template_id"):
        setattr(original, field, getattr(settings, field))
    calls = []

    def timeout(*args, **kwargs):
        calls.append(1)
        raise TimeoutError()

    monkeypatch.setattr(SesClient, "call", timeout)
    for purpose in ("register", "reset"):
        response = client.post(API + "/auth/email-code", json={"email": RECIPIENT, "purpose": purpose})
        assert response.status_code == 503
        assert ("fallback" in response.json()) == (purpose == "register")
    assert len(calls) == 2


@pytest.mark.parametrize("kind", ["code", "review"])
def test_uploadable_template(kind):
    directory = Path(__file__).resolve().parents[2] / "docs" / "tencent-ses"
    html = (directory / f"hanasakinou-ses-{kind}.html").read_text(encoding="utf-8")
    assert re.findall(r"{{(\w+)}}", html) == [kind]
    assert "cid:" not in html
