import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../database/database.service.js';
import type { ProductImageDto } from './catalog.dto.js';
import { categoryCoverJoins, categoryCoverKey } from './category-cover-query.js';
import { ProductMediaStorage } from './media-storage.js';
import { MediaVariants } from './media-variants.js';
import { normalizeProductImage } from './media.service.js';
import { etagFor, matchesEtag } from './public-cache.js';

@Injectable()
export class CategoryCoverService {
  private readonly storage = new ProductMediaStorage();
  private readonly variants = new MediaVariants();
  constructor(private readonly database: DatabaseService) {}

  async image(id: string, width?: number, condition?: string, admin = false) {
    // Recheck visibility and the selected source BEFORE cache/304 handling.
    const result = await this.database.query<{ object_key: string | null }>(
      `SELECT ${categoryCoverKey} AS object_key FROM categories c ${categoryCoverJoins}
       WHERE c.id=$1 AND ($2::boolean OR c.is_visible=true)`,
      [id, admin]
    );
    const key = result.rows[0]?.object_key;
    if (!key) throw new NotFoundException('Image de catégorie introuvable');
    const etag = etagFor(`${key}:${width ?? 'original'}:category-v1`);
    if (!admin && matchesEtag(condition, etag)) return { etag, bytes: undefined };
    return { etag, bytes: await this.variants.get(key, width, () => this.storage.read(key)) };
  }

  async options(id: string, offset: number) {
    const category = await this.database.query('SELECT id FROM categories WHERE id=$1', [id]);
    if (!category.rowCount) throw new NotFoundException('Catégorie introuvable');
    const result = await this.database.query<{ id: string; productName: string; alt: string }>(
      `SELECT m.id,p.name AS "productName",m.alt_text AS alt
       FROM products p JOIN product_media m ON m.product_id=p.id
       WHERE p.category_id=$1 AND p.status='published'
         AND EXISTS(SELECT 1 FROM product_variants v WHERE v.product_id=p.id AND v.is_active)
       ORDER BY p.name,p.id,m.sort_order,m.created_at,m.id LIMIT 25 OFFSET $2`,
      [id, offset]
    );
    return { items: result.rows.slice(0, 24), hasMore: result.rows.length > 24 };
  }

  private async lockCategory(client: PoolClient, id: string) {
    if (!(await client.query('SELECT id FROM categories WHERE id=$1 FOR UPDATE', [id])).rowCount)
      throw new NotFoundException('Catégorie introuvable');
  }

  private async audit(client: PoolClient, id: string, actor: string, source: string) {
    await client.query(
      `INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
       VALUES($1,'category.cover_updated','category',$2,$3)`,
      [actor, id, JSON.stringify({ source })]
    );
  }

  async upload(id: string, input: ProductImageDto, actor: string) {
    const bytes = await normalizeProductImage(input.data);
    const key = this.storage.keyFor(bytes);
    return this.database.transaction(async (client) => {
      await this.lockCategory(client, id);
      await this.storage.write(key, bytes);
      await client.query(
        `INSERT INTO category_covers(category_id,object_key) VALUES($1,$2)
         ON CONFLICT(category_id) DO UPDATE SET object_key=$2,product_media_id=NULL,updated_at=now()`,
        [id, key]
      );
      await this.audit(client, id, actor, 'upload');
      return { id };
    });
  }

  async select(id: string, mediaId: string, actor: string) {
    return this.database.transaction(async (client) => {
      await this.lockCategory(client, id);
      const photo = await client.query(
        `SELECT m.id FROM product_media m JOIN products p ON p.id=m.product_id
         WHERE m.id=$1 AND p.category_id=$2 AND p.status='published'
           AND EXISTS(SELECT 1 FROM product_variants v WHERE v.product_id=p.id AND v.is_active)
         FOR KEY SHARE OF m`,
        [mediaId, id]
      );
      if (!photo.rowCount)
        throw new BadRequestException(
          'Choisissez une photo d’un produit publié de cette catégorie'
        );
      await client.query(
        `INSERT INTO category_covers(category_id,product_media_id) VALUES($1,$2)
         ON CONFLICT(category_id) DO UPDATE SET object_key=NULL,product_media_id=$2,updated_at=now()`,
        [id, mediaId]
      );
      await this.audit(client, id, actor, 'product');
      return { id };
    });
  }

  async reset(id: string, actor: string) {
    return this.database.transaction(async (client) => {
      await this.lockCategory(client, id);
      // Retain uploaded objects for recovery, like product-media removal.
      await client.query('DELETE FROM category_covers WHERE category_id=$1', [id]);
      await this.audit(client, id, actor, 'automatic');
      return { id };
    });
  }
}
