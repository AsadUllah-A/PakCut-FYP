import os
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