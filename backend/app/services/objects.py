"""Private, path-style S3 access. Credentials must come from the configured application."""
import hashlib
import logging
from contextlib import closing

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from app.config import Settings

logger = logging.getLogger(__name__)


class StorageError(Exception):
    pass


def build_key(build_id, index):
    return f"games/builds/{build_id}/{index}"


def cover_key(version_id, digest):
    return f"games/covers/{version_id}/{digest}.webp"


def song_cover_key(song_id: str, digest: str) -> str:
    return f"songs/covers/{song_id}/{digest}.webp"


def avatar_key(user_id: int, digest: str) -> str:
    return f"users/avatars/{user_id}/{digest}.webp"


class ObjectStore:
    def __init__(self, settings: Settings):
        self.bucket = settings.rustfs_bucket
        self.client = None
        if settings.rustfs_access_key and settings.rustfs_secret_key:
            self.client = boto3.client(
                "s3", endpoint_url=settings.rustfs_endpoint, region_name=settings.rustfs_region,
                aws_access_key_id=settings.rustfs_access_key.get_secret_value(),
                aws_secret_access_key=settings.rustfs_secret_key.get_secret_value(),
                config=Config(signature_version="s3v4", s3={"addressing_style": "path"},
                              request_checksum_calculation="when_required",
                              response_checksum_validation="when_required",
                              connect_timeout=4, read_timeout=30, retries={"total_max_attempts": 2}),
            )

    def close(self):
        if self.client:
            self.client.close()

    def call(self, method, key, **options):
        if self.client is None:
            raise StorageError("请设置 RustFS 应用密钥")
        try:
            return getattr(self.client, method)(Bucket=self.bucket, Key=key, **options)
        except (BotoCoreError, ClientError) as error:
            raise StorageError(f"RustFS {method} 失败 ({self.bucket}/{key})") from error

    def put(self, key, body, media_type):
        self.call("put_object", key, Body=body, ContentType=media_type)

    def create_once(self, key, body, media_type):
        # Skip a potentially large re-upload on a rerun. The PUT precondition also
        # protects against a concurrent writer between HEAD and PUT.
        try:
            self.call("head_object", key)
            return
        except StorageError as error:
            cause = error.__cause__
            if not isinstance(cause, ClientError) or cause.response["ResponseMetadata"]["HTTPStatusCode"] not in (403, 404):
                raise
        try:
            self.call("put_object", key, Body=body, ContentType=media_type, IfNoneMatch="*")
        except StorageError as error:
            cause = error.__cause__
            if not isinstance(cause, ClientError) or cause.response["ResponseMetadata"]["HTTPStatusCode"] != 412:
                raise
            # A previous run may have copied this object. Always verify it before use.

    def verify(self, key, size, digest):
        # Resume interrupted reads without trusting multipart ETags as digests.
        actual = hashlib.sha256()
        offset = 0
        for attempt in range(3):
            options = {"Range": f"bytes={offset}-"} if offset else {}
            response = self.call("get_object", key, **options)
            with closing(response["Body"]) as body:
                if size is not None and offset + response["ContentLength"] != size:
                    raise StorageError(f"对象大小校验失败 {key}")
                try:
                    for chunk in body.iter_chunks(128 * 1024):
                        actual.update(chunk)
                        offset += len(chunk)
                    break
                except (BotoCoreError, OSError) as error:
                    if attempt == 2:
                        raise StorageError(f"对象回读中断 {key}") from error
        if actual.hexdigest() != digest:
            raise StorageError(f"对象回读校验失败 {key}")

    def read(self, key):
        with closing(self.call("get_object", key)["Body"]) as body:
            try:
                return body.read()
            except (BotoCoreError, OSError) as error:
                raise StorageError(f"对象读取失败 {key}") from error

    def discard(self, key):
        try:
            self.call("delete_object", key)
            return True
        except StorageError:
            logger.warning("无法回收对象 %s", key, exc_info=True)
            return False
