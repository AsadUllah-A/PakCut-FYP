import os
from io import BytesIO
from pathlib import Path
from typing import Callable
import boto3
from botocore.config import Config
from botocore.exceptions import ClientError
from dotenv import load_dotenv

load_dotenv()

R2_ACCOUNT_ID = os.getenv("CLOUDFLARE_R2_ACCOUNT_ID")
R2_ACCESS_KEY_ID = os.getenv("CLOUDFLARE_R2_ACCESS_KEY_ID")
R2_SECRET_ACCESS_KEY = os.getenv("CLOUDFLARE_R2_SECRET_ACCESS_KEY")
R2_BUCKET_NAME = os.getenv("CLOUDFLARE_R2_BUCKET_NAME")

s3_client = boto3.client(
    "s3",
    endpoint_url=f"https://{R2_ACCOUNT_ID}.r2.cloudflarestorage.com",
    aws_access_key_id=R2_ACCESS_KEY_ID,
    aws_secret_access_key=R2_SECRET_ACCESS_KEY,
    config=Config(signature_version="s3v4"),
    region_name="auto"
)

def generate_presigned_upload_url(object_key: str, expires_in: int = 1800) -> str:
    """
    R2 par direct upload ke liye Presigned URL generate karta hai (default validity: 30 minutes).
    """
    url = s3_client.generate_presigned_url(
        ClientMethod="put_object",
        Params={
            "Bucket": R2_BUCKET_NAME,
            "Key": object_key,
        },
        ExpiresIn=expires_in,
    )
    return url


def generate_presigned_download_url(
    object_key: str,
    expires_in: int = 3600,
    download_name: str | None = None,
) -> str:
    """Generate a short-lived signed URL for authorized playback or download."""
    params = {
        "Bucket": R2_BUCKET_NAME,
        "Key": object_key,
    }
    if download_name:
        params["ResponseContentDisposition"] = f'attachment; filename="{download_name}"'
        params["ResponseContentType"] = "video/mp4"
    url = s3_client.generate_presigned_url(
        ClientMethod="get_object",
        Params=params,
        ExpiresIn=expires_in,
    )
    return url


def delete_object_from_r2(object_key: str) -> bool:
    """
    Cloudflare R2 bucket se video file delete karta hai.
    """
    try:
        s3_client.delete_object(
            Bucket=R2_BUCKET_NAME,
            Key=object_key,
        )
        return True
    except ClientError as e:
        print(f"Error deleting object from R2: {str(e)}")
        return False


def download_object_to_file(object_key: str, destination: Path) -> None:
    """Download an owned R2 object to a caller-managed temporary file."""
    destination.parent.mkdir(parents=True, exist_ok=True)
    s3_client.download_file(R2_BUCKET_NAME, object_key, str(destination))


def upload_file_to_r2(
    source: Path,
    object_key: str,
    content_type: str = "video/mp4",
    on_bytes: Callable[[int], None] | None = None,
) -> None:
    """Upload a processed object to the caller-selected, server-derived key.

    ``on_bytes`` receives the size of every uploaded part, possibly from several threads.
    """
    s3_client.upload_file(
        str(source),
        R2_BUCKET_NAME,
        object_key,
        ExtraArgs={"ContentType": content_type},
        Callback=on_bytes,
    )


def upload_bytes_to_r2(
    content: bytes,
    object_key: str,
    content_type: str,
) -> None:
    """Upload validated binary content to a server-generated object key."""
    s3_client.upload_fileobj(
        BytesIO(content),
        R2_BUCKET_NAME,
        object_key,
        ExtraArgs={"ContentType": content_type},
    )


def download_font_to_file(object_key: str, destination: Path) -> None:
    """Download an owned font object to a caller-managed temporary file."""
    download_object_to_file(object_key, destination)


def delete_font_from_r2(object_key: str) -> bool:
    """Delete a font object after its database reference is safely retired."""
    return delete_object_from_r2(object_key)