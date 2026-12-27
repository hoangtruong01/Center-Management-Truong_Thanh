import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import { NOT_ARCHIVED, assertNotArchived } from '../common/archive/archive';
import {
  NOT_FOUND_MESSAGE,
  idVariants,
  isObjectIdString,
  toIdSet,
} from '../common/authz';
import { emailMatcher } from '../common/email-match';
import { UserRole } from '../common/enums/role.enum';
import { NotificationsService } from '../notifications/notifications.service';
import { User, UserDocument } from '../users/schemas/user.schema';
import { ChildWithLink, UsersService } from '../users/users.service';

export const MAX_CHILDREN_PER_PARENT = 10;
export const MAX_PARENTS_PER_CHILD = 4;

/** Liên kết phụ huynh – con do admin gán (ACC-01), lưu ở users.childrenIds dạng chuỗi. */
@Injectable()
export class ChildLinksService {
  private readonly logger = new Logger(ChildLinksService.name);

  constructor(
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    private readonly usersService: UsersService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Thay toàn bộ con do admin gán. Con khớp theo childEmail không bị ảnh hưởng. */
  async replace(
    parentId: string,
    childIds: string[],
  ): Promise<ChildWithLink[]> {
    const parent = await this.loadParent(parentId);
    const wanted = [...toIdSet(childIds)];
    if (wanted.length > MAX_CHILDREN_PER_PARENT) throw this.tooManyChildren();
    const linked = toIdSet(parent.childrenIds);
    const students = await this.assertLinkable(
      parent,
      wanted,
      wanted.filter((id) => !linked.has(id)),
    );
    const shownBefore = await this.shownIds(parentId);

    await this.users
      .updateOne({ _id: parent._id }, { $set: { childrenIds: wanted } })
      .exec();
    await this.notifyNew(parentId, students, shownBefore);
    return this.usersService.getParentChildren(parentId);
  }

  async add(parentId: string, childId: string): Promise<ChildWithLink[]> {
    const parent = await this.loadParent(parentId);
    const id = childId.toLowerCase();
    if (toIdSet(parent.childrenIds).has(id)) {
      return this.usersService.getParentChildren(parentId);
    }
    const students = await this.assertLinkable(parent, [id], [id]);
    const shownBefore = await this.shownIds(parentId);

    // Điều kiện nằm trong câu ghi: hai admin cùng thêm cũng không vượt giới hạn, không trùng.
    const res = await this.users
      .updateOne(
        {
          _id: parent._id,
          childrenIds: { $ne: id },
          [`childrenIds.${MAX_CHILDREN_PER_PARENT - 1}`]: { $exists: false },
        },
        { $push: { childrenIds: id } },
      )
      .exec();
    if (res.matchedCount === 0) {
      const now = await this.loadParent(parentId);
      if (!toIdSet(now.childrenIds).has(id)) throw this.tooManyChildren();
    } else {
      await this.notifyNew(parentId, students, shownBefore);
    }
    return this.usersService.getParentChildren(parentId);
  }

  async remove(parentId: string, childId: string): Promise<ChildWithLink[]> {
    const parent = await this.loadParent(parentId);
    const id = childId.toLowerCase();
    if (!toIdSet(parent.childrenIds).has(id)) {
      const children = await this.usersService.getParentChildren(parentId);
      if (children.some((c) => String(c._id) === id)) {
        throw new ConflictException({
          statusCode: 409,
          code: 'CHILD_LINKED_BY_EMAIL',
          message:
            'Học sinh này được liên kết theo email con trong hồ sơ phụ huynh. Hãy sửa email con ở hồ sơ phụ huynh để bỏ liên kết.',
        });
      }
      return children;
    }
    // Collection gốc: gỡ cả id cũ lưu dạng ObjectId.
    await this.users.collection.updateOne({ _id: parent._id }, {
      $pull: { childrenIds: { $in: idVariants(id) } },
      $set: { updatedAt: new Date() },
    } as object);
    return this.usersService.getParentChildren(parentId);
  }

  // ---------- Bên trong ----------

  private async loadParent(parentId: string) {
    const parent = isObjectIdString(parentId)
      ? await this.users
          .findOne({ _id: parentId, role: UserRole.Parent })
          .select('childrenIds childEmail archivedAt')
          .lean()
          .exec()
      : null;
    if (!parent) throw new NotFoundException(NOT_FOUND_MESSAGE);
    assertNotArchived('user', parent);
    return parent;
  }

  private async shownIds(parentId: string): Promise<Set<string>> {
    const children = await this.usersService.getParentChildren(parentId);
    return new Set(children.map((c) => String(c._id)));
  }

  private badChildren(code: string, message: string, childIds: string[]) {
    return new BadRequestException({
      statusCode: 400,
      code,
      message,
      childIds,
    });
  }

  private tooManyChildren() {
    return new BadRequestException({
      statusCode: 400,
      code: 'TOO_MANY_CHILDREN',
      message: `Mỗi phụ huynh được gán tối đa ${MAX_CHILDREN_PER_PARENT} học sinh`,
    });
  }

  /**
   * Mọi id phải là học sinh. Chỉ con MỚI bị kiểm lưu trữ và số phụ huynh, để PH đang có con
   * đã lưu trữ vẫn sửa được danh sách.
   */
  private async assertLinkable(
    parent: { _id: Types.ObjectId; childEmail?: string },
    ids: string[],
    newIds: string[],
  ) {
    const valid = ids.filter((id) => isObjectIdString(id));
    const students = await this.users
      .find({ _id: { $in: valid }, role: UserRole.Student })
      .select('name email archivedAt')
      .lean()
      .exec();
    const byId = new Map(students.map((s) => [String(s._id), s]));

    const notStudent = ids.filter((id) => !byId.has(id));
    if (notStudent.length > 0) {
      throw this.badChildren(
        'CHILD_NOT_STUDENT',
        'Chỉ gán được tài khoản học sinh cho phụ huynh',
        notStudent,
      );
    }
    const added = newIds.map((id) => byId.get(id)!);
    const archived = added.filter((s) => s.archivedAt);
    if (archived.length > 0) {
      throw this.badChildren(
        'CHILD_ARCHIVED',
        'Học sinh đang được lưu trữ. Hãy khôi phục trước.',
        archived.map((s) => String(s._id)),
      );
    }
    const counts = await Promise.all(
      added.map((s) => this.countOtherParents(parent._id, s)),
    );
    const full = added.filter((_, i) => counts[i] >= MAX_PARENTS_PER_CHILD);
    if (full.length > 0) {
      throw new ConflictException({
        statusCode: 409,
        code: 'CHILD_TOO_MANY_PARENTS',
        message: `Mỗi học sinh có tối đa ${MAX_PARENTS_PER_CHILD} phụ huynh liên kết`,
        childIds: full.map((s) => String(s._id)),
      });
    }
    return students;
  }

  /** Phụ huynh khác đang liên kết với học sinh, theo cả childrenIds và childEmail. */
  private countOtherParents(
    parentId: Types.ObjectId,
    student: { _id: Types.ObjectId; email?: string },
  ): Promise<number> {
    const or: FilterQuery<UserDocument>[] = [
      { childrenIds: String(student._id) },
    ];
    if (student.email) or.push({ childEmail: emailMatcher(student.email) });
    return this.users
      .countDocuments({
        _id: { $ne: parentId },
        role: UserRole.Parent,
        ...NOT_ARCHIVED,
        $or: or,
      })
      .exec();
  }

  /** Báo phụ huynh về con mới thấy được. Lỗi gửi không làm hỏng việc gán. */
  private async notifyNew(
    parentId: string,
    students: Array<{ _id: Types.ObjectId; name: string }>,
    shownBefore: Set<string>,
  ): Promise<void> {
    for (const s of students) {
      if (shownBefore.has(String(s._id))) continue;
      try {
        await this.notifications.create({
          userId: parentId,
          title: 'Đã liên kết với con',
          body: `Trung tâm đã liên kết tài khoản của bạn với học sinh ${s.name}. Bạn xem được lịch học, điểm danh, điểm và học phí của em.`,
          type: 'child_linked',
        });
      } catch (err) {
        this.logger.error(`Không báo được cho PH ${parentId}: ${String(err)}`);
      }
    }
  }
}
