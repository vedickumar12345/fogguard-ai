import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import crypto from 'crypto';

function getAwsRegion(): string {
  return (process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || '').trim();
}

function hasAwsCreds(): boolean {
  const region = getAwsRegion();
  const accessKey = (process.env.AWS_ACCESS_KEY_ID || '').trim();
  const secretKey = (process.env.AWS_SECRET_ACCESS_KEY || '').trim();
  return Boolean(region && accessKey && secretKey);
}

export function isS3Configured(): boolean {
  return Boolean((process.env.AWS_S3_BUCKET || '').trim() && hasAwsCreds());
}

export function isSnsConfigured(): boolean {
  return Boolean((process.env.AWS_SNS_TOPIC_ARN || '').trim() && hasAwsCreds());
}

export function getS3BucketName(): string | null {
  const b = (process.env.AWS_S3_BUCKET || '').trim();
  return b || null;
}

export function getSnsTopicArn(): string | null {
  const arn = (process.env.AWS_SNS_TOPIC_ARN || '').trim();
  return arn || null;
}

export async function uploadRoadPhotoToS3(params: {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  base64Data: string;
  fogIntensity?: string;
  visibilityCategory?: string;
}): Promise<{ stored: boolean; bucket: string | null; key: string | null; error?: string }> {
  const bucket = getS3BucketName();
  if (!bucket || !hasAwsCreds()) {
    return { stored: false, bucket: null, key: null };
  }

  try {
    const ext =
      params.mimeType === 'image/png' ? 'png' : params.mimeType === 'image/webp' ? 'webp' : 'jpg';
    const day = new Date().toISOString().slice(0, 10);
    const key = `road-photos/${day}/${crypto.randomBytes(6).toString('hex')}.${ext}`;
    const body = Buffer.from(params.base64Data, 'base64');

    const client = new S3Client({ region: getAwsRegion() });
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: body,
        ContentType: params.mimeType,
        Metadata: {
          'fog-intensity': String(params.fogIntensity || 'unknown').slice(0, 64),
          visibility: String(params.visibilityCategory || 'unknown').slice(0, 64),
        },
      })
    );

    return { stored: true, bucket, key };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'S3 upload failed';
    console.warn('[aws-s3] Photo archival skipped:', message);
    return { stored: false, bucket, key: null, error: message };
  }
}

export async function publishFogAlertToSns(params: {
  severity: 'MODERATE' | 'HIGH' | 'CRITICAL';
  category: string;
  location: string;
  riskScore: number | null;
  explanation: string;
  precautions: string[];
}): Promise<{ published: boolean; messageId: string | null; error?: string }> {
  const topicArn = getSnsTopicArn();
  if (!topicArn || !hasAwsCreds()) {
    return { published: false, messageId: null };
  }

  try {
    const client = new SNSClient({ region: getAwsRegion() });
    const subject = `FogGuard ${params.severity}: ${params.category} - ${params.location}`.slice(
      0,
      98
    );
    const lines = [
      `FogGuard AI Highway Fog Alert`,
      `Severity: ${params.severity}`,
      `Category: ${params.category}`,
      `Location: ${params.location}`,
      params.riskScore !== null ? `Risk Score: ${params.riskScore}/100` : '',
      ``,
      params.explanation,
      params.precautions.length ? `\nSafety Precautions:\n- ${params.precautions.join('\n- ')}` : '',
      ``,
      `Reminder: Use low-beam headlights and fog lamps. Never drive with hazard flashers on.`,
    ].filter(Boolean);

    const res = await client.send(
      new PublishCommand({
        TopicArn: topicArn,
        Subject: subject,
        Message: lines.join('\n'),
        MessageAttributes: {
          severity: {
            DataType: 'String',
            StringValue: params.severity,
          },
        },
      })
    );

    return { published: true, messageId: res.MessageId ?? null };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'SNS publish failed';
    console.warn('[aws-sns] Alert publish skipped:', message);
    return { published: false, messageId: null, error: message };
  }
}
