import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { v2 as cloudinary, UploadApiOptions, UploadApiResponse } from 'cloudinary';
import { Readable } from 'stream';
import { reportPlatformUsage } from '../common/platform-usage';

export interface StoredFile {
  url: string;
  publicId: string;
  bytes: number;
}

/**
 * Archivos de Magenta (fotos de evidencia y firmas) en Cloudinary: la misma
 * cuenta del ecosistema que usa Shotra, bajo la carpeta "magenta/".
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly configured: boolean;

  constructor() {
    const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;
    this.configured = Boolean(CLOUDINARY_CLOUD_NAME && CLOUDINARY_API_KEY && CLOUDINARY_API_SECRET);
    if (this.configured) {
      cloudinary.config({
        cloud_name: CLOUDINARY_CLOUD_NAME,
        api_key: CLOUDINARY_API_KEY,
        api_secret: CLOUDINARY_API_SECRET,
        secure: true,
      });
    } else {
      this.logger.warn('Cloudinary sin configurar (CLOUDINARY_*): no se pueden subir fotos ni firmas');
    }
  }

  /**
   * Sube una imagen con un publicId fijo. Con `overwrite: false`, reintentar
   * la misma subida devuelve el archivo que ya existe en vez de duplicarlo.
   */
  async uploadImage(buffer: Buffer, publicId: string, options: UploadApiOptions = {}): Promise<StoredFile> {
    if (!this.configured) {
      throw new ServiceUnavailableException('El almacenamiento de fotos no está disponible. Intente más tarde.');
    }
    const result = await new Promise<UploadApiResponse>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          public_id: publicId,
          resource_type: 'image',
          overwrite: false,
          // Tope de tamaño por si el teléfono no reduce la foto
          transformation: [{ width: 2000, height: 2000, crop: 'limit' }],
          ...options,
        },
        (error, res) => (error || !res ? reject(error ?? new Error('Upload failed')) : resolve(res)),
      );
      Readable.from(buffer).pipe(stream);
    }).catch((err) => {
      this.logger.error(`Cloudinary: no se pudo subir ${publicId}: ${err?.message}`);
      throw new ServiceUnavailableException('No se pudo guardar la imagen. Intente de nuevo.');
    });
    // Reintento de una subida que ya existía: Cloudinary no guardó nada nuevo
    if (!(result as { existing?: boolean }).existing) {
      reportPlatformUsage({ platform: 'CLOUDINARY', metric: 'uploads', quantity: 1 });
      reportPlatformUsage({ platform: 'CLOUDINARY', metric: 'upload_bytes', quantity: result.bytes || 0 });
    }
    return { url: result.secure_url, publicId: result.public_id, bytes: result.bytes };
  }

  /** Borra un archivo; si falla, solo se registra (el registro ya se borró). */
  async remove(publicId: string | null | undefined): Promise<void> {
    if (!publicId || !this.configured) return;
    try {
      await cloudinary.uploader.destroy(publicId, { resource_type: 'image', invalidate: true });
    } catch (err) {
      this.logger.warn(`Cloudinary: no se pudo borrar ${publicId}: ${(err as Error)?.message}`);
    }
  }
}
