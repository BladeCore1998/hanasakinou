from typing import Literal

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    mysql_host: str = "127.0.0.1"
    mysql_port: int = Field(default=3306, ge=1, le=65535)
    mysql_database: str = "hanasaki"
    mysql_user: str = "hana"
    mysql_password: SecretStr = SecretStr("")
    mysql_charset: str = "utf8mb4"

    redis_host: str = "redis"
    redis_port: int = Field(default=6379, ge=1, le=65535)
    redis_db: int = Field(default=0, ge=0, le=15)
    redis_password: SecretStr = SecretStr("")

    rustfs_endpoint: str = "http://rustfs:9000"
    rustfs_region: str = "us-east-1"
    rustfs_bucket: str = "hanasaki"
    rustfs_access_key: SecretStr = SecretStr("")
    rustfs_secret_key: SecretStr = SecretStr("")

    game_storage: str = ".game-files"
    game_storage_backend: Literal["rustfs", "local"] = "rustfs"
    game_domain: str = "localhost:8000"
    game_upload_concurrency: int = Field(default=8, ge=1, le=16)
    game_upload_wait_seconds: int = Field(default=10, ge=0, le=30)

    secure_cookie: bool = False
    docs: bool = True
    # 缺少显式选择时兼容旧部署。腾讯云模式下不读取 SMTP 凭据发信。
    mail_provider: Literal["smtp", "tencent_ses"] = "smtp"
    ses_region: Literal["ap-hongkong", "ap-guangzhou"] = "ap-hongkong"
    ses_secret_id: SecretStr = SecretStr("")
    ses_secret_key: SecretStr = SecretStr("")
    ses_code_template_id: int = Field(default=0, ge=0)
    ses_review_template_id: int = Field(default=0, ge=0)
    smtp_host: str = ""
    smtp_port: int = 465
    smtp_security: Literal["ssl", "starttls", "loopback"] = "ssl"
    smtp_user: str = ""
    smtp_password: SecretStr = SecretStr("")
    mail_from: str = ""

    @model_validator(mode="after")
    def check_transport(self):
        if self.mail_provider == "smtp" and self.smtp_security == "loopback" and (
            self.smtp_host != "127.0.0.1"
            or self.smtp_user
            or self.smtp_password.get_secret_value()
        ):
            raise ValueError("本地测试收件箱只允许使用回环地址，禁止配置认证信息")
        return self

    @property
    def url(self) -> URL:
        if not self.mysql_password:
            raise ValueError("请设置 MYSQL_PASSWORD 以连接 MySQL 8")
        return URL.create(
            "mysql+pymysql",
            username=self.mysql_user,
            password=self.mysql_password.get_secret_value(),
            host=self.mysql_host,
            port=self.mysql_port,
            database=self.mysql_database,
            query={"charset": self.mysql_charset},
        )
