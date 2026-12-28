import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { isDuplicateKeyError } from '../common/mongo/duplicate-key';
import {
  CreateScholarshipTypeDto,
  UpdateScholarshipSettingsDto,
  UpdateScholarshipTypeDto,
} from './dto/scholarship-settings.dto';
import {
  ScholarshipSettings,
  ScholarshipSettingsDocument,
  ScholarshipTypeEntry,
  defaultScholarshipSettings,
} from './schemas/scholarship-settings.schema';
import {
  assertScholarshipValue,
  scholarshipConflict,
  scholarshipNotFound,
} from './scholarship-errors';

const sameName = (a: string, b: string) =>
  a.normalize('NFC').toLocaleLowerCase('vi') ===
  b.normalize('NFC').toLocaleLowerCase('vi');

@Injectable()
export class ScholarshipSettingsService {
  constructor(
    @InjectModel(ScholarshipSettings.name)
    private readonly model: Model<ScholarshipSettingsDocument>,
  ) {}

  async get(): Promise<ScholarshipSettings> {
    const saved = await this.model
      .findById('default')
      .lean<ScholarshipSettings>()
      .exec();
    return saved ?? defaultScholarshipSettings();
  }

  async update(dto: UpdateScholarshipSettingsDto): Promise<void> {
    const settings = await this.get();
    settings.scholarshipCapPercent =
      dto.scholarshipCapPercent ?? settings.scholarshipCapPercent;
    settings.capExceedPolicy = dto.capExceedPolicy ?? settings.capExceedPolicy;
    await this.save(settings);
  }

  async createType(
    dto: CreateScholarshipTypeDto,
  ): Promise<ScholarshipTypeEntry> {
    const settings = await this.get();
    assertScholarshipValue(dto.defaultMode, dto.defaultValue);
    this.assertNewName(settings, dto.name);
    const type: ScholarshipTypeEntry = {
      _id: new Types.ObjectId(),
      name: dto.name,
      defaultMode: dto.defaultMode,
      defaultValue: dto.defaultValue,
      active: true,
    };
    settings.types.push(type);
    await this.save(settings);
    return type;
  }

  async updateType(
    id: string,
    dto: UpdateScholarshipTypeDto,
  ): Promise<ScholarshipTypeEntry> {
    const settings = await this.get();
    const type = settings.types.find((t) => String(t._id) === id);
    if (!type) throw scholarshipNotFound();
    const modeChanged =
      dto.defaultMode !== undefined && dto.defaultMode !== type.defaultMode;
    if (modeChanged || dto.defaultValue !== undefined) {
      assertScholarshipValue(
        dto.defaultMode ?? type.defaultMode,
        dto.defaultValue,
      );
    }
    if (dto.name !== undefined) this.assertNewName(settings, dto.name, type);
    type.name = dto.name ?? type.name;
    type.defaultMode = dto.defaultMode ?? type.defaultMode;
    type.defaultValue = dto.defaultValue ?? type.defaultValue;
    type.active = dto.active ?? type.active;
    await this.save(settings);
    return type;
  }

  private assertNewName(
    settings: ScholarshipSettings,
    name: string,
    self?: ScholarshipTypeEntry,
  ): void {
    if (settings.types.some((t) => t !== self && sameName(t.name, name))) {
      throw scholarshipConflict('SCHOLARSHIP_TYPE_DUPLICATE');
    }
  }

  /** Ghi nếu chưa ai ghi từ lúc đọc. Lần lưu đầu tiên thì tạo bản ghi. */
  private async save(settings: ScholarshipSettings): Promise<void> {
    const { _id, rev, ...rest } = settings;
    const next = { ...rest, rev: rev + 1 };
    if (rev === 0) {
      try {
        await this.model.create({ _id, ...next });
      } catch (err) {
        if (!isDuplicateKeyError(err)) throw err;
        throw scholarshipConflict('SCHOLARSHIP_SETTINGS_CHANGED');
      }
      return;
    }
    const { matchedCount } = await this.model
      .updateOne({ _id, rev }, { $set: next })
      .exec();
    if (matchedCount === 0) {
      throw scholarshipConflict('SCHOLARSHIP_SETTINGS_CHANGED');
    }
  }
}
