import { v2 as cloudinary } from 'cloudinary';
import { PassThrough } from 'stream';
import { reportPlatformUsage } from '../common/platform-usage';
import { StorageService } from './storage.service';

jest.mock('../common/platform-usage', () => ({ reportPlatformUsage: jest.fn() }));

describe('StorageService: consumo de Cloudinary', () => {
  const report = reportPlatformUsage as jest.Mock;
  const env = { ...process.env };

  beforeEach(() => {
    report.mockClear();
    Object.assign(process.env, { CLOUDINARY_CLOUD_NAME: 'x', CLOUDINARY_API_KEY: 'x', CLOUDINARY_API_SECRET: 'x' });
  });
  afterEach(() => { process.env = { ...env }; jest.restoreAllMocks(); });

  const upload = (extra: object) => {
    jest.spyOn(cloudinary.uploader, 'upload_stream').mockImplementation(((_o: any, cb: any) => {
      setImmediate(() => cb(undefined, { secure_url: 'u', public_id: 'p', bytes: 1234, ...extra }));
      return new PassThrough().resume();
    }) as any);
    return new StorageService().uploadImage(Buffer.from('a'), 'p');
  };

  it('reporta la subida y sus bytes', async () => {
    await upload({});
    expect(report).toHaveBeenCalledWith({ platform: 'CLOUDINARY', metric: 'uploads', quantity: 1 });
    expect(report).toHaveBeenCalledWith({ platform: 'CLOUDINARY', metric: 'upload_bytes', quantity: 1234 });
  });

  it('un reintento de algo ya subido no se cuenta dos veces', async () => {
    await upload({ existing: true });
    expect(report).not.toHaveBeenCalled();
  });
});
