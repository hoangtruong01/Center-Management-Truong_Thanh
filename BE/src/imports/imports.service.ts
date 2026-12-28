import { Injectable, BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { UsersService } from '../users/users.service';
import { UserExistsException } from '../users/user-exists';
import { ClassesService } from '../classes/classes.service';
import { BranchesService } from '../branches/branches.service';
import { UserRole } from '../common/enums/role.enum';
import { AccountScholarshipService } from '../scholarships/account-scholarship.service';
import { UserStatus } from '../common/enums/user-status.enum';
import { generateTempPassword } from '../common/security/temp-password';
import {
  ImportUsersDto,
  ImportResult,
  ImportResponse,
} from './dto/import-users.dto';
import { UNREADABLE, readImportCell } from './import-cell';
import {
  branchMismatch,
  readBirthDate,
  readPhone,
  readSubjects,
} from './import-fields';
import { readScholarshipPercent } from './import-percent';

const FIX_CELL =
  'Ô đang báo lỗi hoặc công thức chưa có kết quả, vui lòng nhập thẳng giá trị vào ô.';

@Injectable()
export class ImportsService {
  constructor(
    private readonly usersService: UsersService,
    private readonly classesService: ClassesService,
    private readonly branchesService: BranchesService,
    private readonly accountScholarships: AccountScholarshipService,
  ) {}

  // SEC-03 (3.1): mỗi tài khoản import có mật khẩu tạm ngẫu nhiên riêng (không dùng
  // mật khẩu chung). Chỉ trả trong báo cáo import, không ghi log.
  private generateTempPassword(): string {
    return generateTempPassword();
  }

  // Đọc file Excel .xlsx: mỗi dòng có dữ liệu kèm số dòng thật trong file (dòng trống bị bỏ qua)
  async parseFile(
    buffer: Buffer,
    mimetype: string,
  ): Promise<{ rowNumber: number; data: Record<string, any> }[]> {
    try {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
      const worksheet = workbook.worksheets[0];

      if (!worksheet || worksheet.rowCount === 0) {
        return [];
      }

      const headers: string[] = [];
      const headerRow = worksheet.getRow(1);
      headerRow.eachCell((cell, colNumber) => {
        const header = readImportCell(cell);
        if (header === UNREADABLE) {
          throw new BadRequestException(
            `Dòng 1: tiêu đề ở ô ${cell.address} không đọc được. ${FIX_CELL}`,
          );
        }
        headers[colNumber - 1] = String(header || '');
      });

      const data: { rowNumber: number; data: Record<string, any> }[] = [];
      worksheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return; // Skip header row

        const rowData: Record<string, any> = {};
        row.eachCell((cell, colNumber) => {
          const header = headers[colNumber - 1];
          if (header) {
            rowData[header] = readImportCell(cell);
          }
        });

        // Fill missing columns with empty string
        headers.forEach((header) => {
          if (!(header in rowData)) {
            rowData[header] = '';
          }
        });

        data.push({ rowNumber, data: rowData });
      });

      return data;
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException(
        'Không thể đọc file. Vui lòng kiểm tra định dạng file.',
      );
    }
  }

  // Chuẩn hóa tên cột (loại bỏ dấu, lowercase)
  private normalizeColumnName(name: string): string {
    return name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/[^a-z0-9]/g, '');
  }

  // Map column names từ tiếng Việt sang English
  private mapColumns(row: Record<string, any>): Record<string, any> {
    const mapping: Record<string, string> = {
      hoten: 'name',
      ten: 'name',
      hovaten: 'name',
      email: 'email',
      sodienthoai: 'phone',
      dienthoai: 'phone',
      sdt: 'phone',
      ngaysinh: 'dateOfBirth',
      namsinh: 'dateOfBirth',
      monday: 'subject',
      mon: 'subject',
      gioitinh: 'gender',
      tenphuhuynh: 'parentName',
      sdtphuhuynh: 'parentPhone',
      emailcon: 'childEmail',
      emailconhocsinh: 'childEmail',
      emailhocsinh: 'childEmail',
      coso: 'branch',
      chinhanh: 'branch',
      // Thêm mapping cho học bổng
      hocbong: 'hasScholarship',
      cohocbong: 'hasScholarship',
      loaihocbong: 'scholarshipType',
      phantramhocbong: 'scholarshipPercent',
      phantram: 'scholarshipPercent',
      giamhocphi: 'scholarshipPercent',
    };

    const result: Record<string, any> = {};
    for (const [key, value] of Object.entries(row)) {
      const normalizedKey = this.normalizeColumnName(key);
      const mappedKey = mapping[normalizedKey] || normalizedKey;
      result[mappedKey] = value;
    }
    return result;
  }

  // Validate email
  private isValidEmail(email: string): boolean {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  }

  // Validate row data
  private validateRow(
    row: Record<string, any>,
    rowIndex: number,
  ): { valid: boolean; error?: string } {
    if (!row.name || String(row.name).trim() === '') {
      return { valid: false, error: `Dòng ${rowIndex}: Thiếu họ tên` };
    }
    if (!row.email || String(row.email).trim() === '') {
      return { valid: false, error: `Dòng ${rowIndex}: Thiếu email` };
    }
    if (!this.isValidEmail(String(row.email).trim())) {
      return {
        valid: false,
        error: `Dòng ${rowIndex}: Email không hợp lệ (${row.email})`,
      };
    }
    return { valid: true };
  }

  // Import users từ file
  async importUsers(
    buffer: Buffer,
    mimetype: string,
    dto: ImportUsersDto,
    adminId: string,
  ): Promise<ImportResponse> {
    const rawData = await this.parseFile(buffer, mimetype);

    if (rawData.length === 0) {
      throw new BadRequestException('File không có dữ liệu');
    }

    // Lấy tên cơ sở trước khi tạo tài khoản nào: cơ sở không tồn tại thì từ chối cả file.
    const hasBranchColumn = rawData.some(
      ({ data }) => this.mapColumns(data).branch,
    );
    const selectedBranch = hasBranchColumn
      ? (await this.branchesService.findOne(dto.branchId)).name
      : '';

    const results: ImportResult[] = [];
    let successful = 0;
    let failed = 0;
    const createdUserIds: string[] = []; // Lưu ID các user được tạo thành công

    for (const { rowNumber: rowIndex, data: rawRow } of rawData) {
      const unreadable = Object.keys(rawRow).filter(
        (header) => rawRow[header] === UNREADABLE,
      );
      for (const header of unreadable) rawRow[header] = undefined;
      const row = this.mapColumns(rawRow);

      if (unreadable.length > 0) {
        results.push({
          success: false,
          row: rowIndex,
          email: row.email,
          name: row.name,
          error: `Dòng ${rowIndex}: Không đọc được cột ${unreadable
            .map((header) => `"${header}"`)
            .join(', ')}. ${FIX_CELL}`,
        });
        failed++;
        continue;
      }

      // Validate
      const validation = this.validateRow(row, rowIndex);
      if (!validation.valid) {
        results.push({
          success: false,
          row: rowIndex,
          email: row.email,
          name: row.name,
          error: validation.error,
        });
        failed++;
        continue;
      }

      // Generate temp password
      const tempPassword = this.generateTempPassword();

      try {
        // Map giới tính
        let gender: 'male' | 'female' | 'other' | undefined;
        if (row.gender) {
          const genderStr = String(row.gender).toLowerCase().trim();
          if (genderStr === 'nam' || genderStr === 'male') {
            gender = 'male';
          } else if (
            genderStr === 'nữ' ||
            genderStr === 'nu' ||
            genderStr === 'female'
          ) {
            gender = 'female';
          } else {
            gender = 'other';
          }
        }

        const wrongBranch = branchMismatch(row.branch, selectedBranch);
        if (wrongBranch) {
          throw new BadRequestException(`Dòng ${rowIndex}: ${wrongBranch}`);
        }

        const birthDate = readBirthDate(row.dateOfBirth);
        if (birthDate.error) {
          throw new BadRequestException(`Dòng ${rowIndex}: ${birthDate.error}`);
        }

        // Tạo user với mustChangePassword = true
        const createData: any = {
          name: String(row.name).trim(),
          email: String(row.email).trim().toLowerCase(),
          phone: readPhone(row.phone),
          password: tempPassword,
          role: dto.role,
          branchId: dto.branchId,
          dateOfBirth: birthDate.value,
          gender,
          status: UserStatus.Active,
          mustChangePassword: true,
        };

        // Thêm thông tin phụ huynh cho học sinh
        if (dto.role === UserRole.Student) {
          if (row.parentName)
            createData.parentName = String(row.parentName).trim();
          if (row.parentPhone)
            createData.parentPhone = readPhone(row.parentPhone);

          // Xử lý học bổng
          if (row.hasScholarship) {
            const scholarshipStr = String(row.hasScholarship)
              .toLowerCase()
              .trim();
            createData.hasScholarship = [
              'có',
              'co',
              'yes',
              'true',
              '1',
              'x',
            ].includes(scholarshipStr);
          }

          if (createData.hasScholarship && row.scholarshipType) {
            const typeStr = String(row.scholarshipType).toLowerCase().trim();
            // Map loại học bổng
            if (
              typeStr.includes('giao vien') ||
              typeStr.includes('giáo viên') ||
              typeStr === 'teacher_child'
            ) {
              createData.scholarshipType = 'teacher_child';
            } else if (
              typeStr.includes('ngheo') ||
              typeStr.includes('nghèo') ||
              typeStr === 'poor_family'
            ) {
              createData.scholarshipType = 'poor_family';
            } else if (
              typeStr.includes('mo coi') ||
              typeStr.includes('mồ côi') ||
              typeStr === 'orphan'
            ) {
              createData.scholarshipType = 'orphan';
            }
          }

          if (createData.hasScholarship) {
            const percent = readScholarshipPercent(row.scholarshipPercent);
            if (percent.error) {
              throw new BadRequestException(
                `Dòng ${rowIndex}: ${percent.error}`,
              );
            }
            createData.scholarshipPercent = percent.value;
          }
        }

        if (dto.role === UserRole.Teacher && row.subject) {
          createData.subjects = readSubjects(row.subject);
        }

        // Thêm email con cho phụ huynh
        if (dto.role === UserRole.Parent && row.childEmail) {
          createData.childEmail = String(row.childEmail).trim().toLowerCase();
        }

        const newUser = await this.usersService.create(createData);
        if (dto.role === UserRole.Student) {
          await this.accountScholarships.adoptNew(
            newUser,
            adminId,
            'Nhập từ file Excel',
          );
        }

        // Lưu ID để thêm vào lớp sau
        createdUserIds.push((newUser as any)._id.toString());

        results.push({
          success: true,
          row: rowIndex,
          email: String(row.email).trim().toLowerCase(),
          name: String(row.name).trim(),
          tempPassword,
        });
        successful++;
      } catch (error: any) {
        const errorMessage = error.message || 'Lỗi không xác định';
        results.push({
          success: false,
          row: rowIndex,
          email: String(row.email).trim(),
          name: String(row.name).trim(),
          error:
            error instanceof UserExistsException
              ? error.fields
                  .map((field) =>
                    field === 'email'
                      ? `Email đã tồn tại: ${row.email}`
                      : `Số điện thoại đã tồn tại: ${row.phone}`,
                  )
                  .join('; ')
              : errorMessage,
        });
        failed++;
      }
    }

    // Nếu có classId và role là student, thêm học sinh vào lớp
    let enrolled: number | undefined;
    let classError: string | undefined;
    if (
      dto.classId &&
      dto.role === UserRole.Student &&
      createdUserIds.length > 0
    ) {
      try {
        const res = await this.classesService.addStudentsToClass(
          dto.classId,
          createdUserIds,
        );
        enrolled = res.added.length;
        if (res.rejected.length > 0) {
          classError = res.rejected
            .map((r) => `${r.studentName}: ${r.message}`)
            .join('\n');
        }
      } catch (error: any) {
        // Tài khoản đã tạo xong nên không báo lỗi cả lượt import, chỉ báo phần thêm vào lớp.
        enrolled = 0;
        classError = error?.message || 'Không thêm được học sinh vào lớp';
      }
    }

    return {
      total: rawData.length,
      successful,
      failed,
      results,
      classId: dto.classId, // Trả về classId để frontend biết
      ...(enrolled !== undefined && { enrolled }),
      ...(classError && { classError }),
    };
  }

  // Tạo file template Excel
  async generateTemplate(role: UserRole, branchId?: string): Promise<Buffer> {
    // Lấy danh sách cơ sở để thêm vào dropdown
    const branches = await this.branchesService.findAll();
    const branchNames = branches.map((b) => b.name).join(', ');

    let headers: string[];
    let sampleData: any[];

    switch (role) {
      case UserRole.Student:
        headers = [
          'Họ tên',
          'Email',
          'Số điện thoại',
          'Ngày sinh',
          'Giới tính',
          'Tên phụ huynh',
          'SĐT phụ huynh',
          'Học bổng',
          'Loại học bổng',
          'Phần trăm (%)',
          'Cơ sở',
        ];
        sampleData = [
          {
            'Họ tên': 'Nguyễn Văn A',
            Email: 'nguyenvana@email.com',
            'Số điện thoại': '0123456789',
            'Ngày sinh': '2010-01-15',
            'Giới tính': 'Nam',
            'Tên phụ huynh': 'Nguyễn Văn Cha',
            'SĐT phụ huynh': '0912345678',
            'Học bổng': 'Có',
            'Loại học bổng': 'Con giáo viên',
            'Phần trăm (%)': '50',
            'Cơ sở': branches[0]?.name || 'Cơ sở 1',
          },
          {
            'Họ tên': 'Trần Thị B',
            Email: 'tranthib@email.com',
            'Số điện thoại': '0987654321',
            'Ngày sinh': '2011-05-20',
            'Giới tính': 'Nữ',
            'Tên phụ huynh': 'Trần Văn Mẹ',
            'SĐT phụ huynh': '0987654321',
            'Học bổng': 'Không',
            'Loại học bổng': '',
            'Phần trăm (%)': '',
            'Cơ sở': branches[0]?.name || 'Cơ sở 1',
          },
          {
            'Họ tên': 'Lê Văn C',
            Email: 'levanc@email.com',
            'Số điện thoại': '0369852147',
            'Ngày sinh': '2010-08-10',
            'Giới tính': 'Nam',
            'Tên phụ huynh': '',
            'SĐT phụ huynh': '',
            'Học bổng': 'Có',
            'Loại học bổng': 'Hộ nghèo',
            'Phần trăm (%)': '100',
            'Cơ sở': branches[0]?.name || 'Cơ sở 1',
          },
        ];
        // Thêm ghi chú về các cơ sở có sẵn
        if (branches.length > 0) {
          sampleData.push({
            'Họ tên': `[GHI CHÚ: Cơ sở có sẵn: ${branchNames}]`,
            Email: '',
            'Số điện thoại': '',
            'Ngày sinh': '',
            'Giới tính': '[Nam/Nữ]',
            'Tên phụ huynh': '',
            'SĐT phụ huynh': '',
            'Học bổng': '[Có/Không]',
            'Loại học bổng': '[Con giáo viên/Hộ nghèo/Con mồ côi]',
            'Phần trăm (%)': '[0-100]',
            'Cơ sở': '',
          });
        }
        break;

      case UserRole.Teacher:
        headers = [
          'Họ tên',
          'Email',
          'Số điện thoại',
          'Ngày sinh',
          'Giới tính',
          'Môn dạy',
        ];
        sampleData = [
          {
            'Họ tên': 'Cô Nguyễn Thị C',
            Email: 'nguyenthic@email.com',
            'Số điện thoại': '0111222333',
            'Ngày sinh': '1990-03-10',
            'Giới tính': 'Nữ',
            'Môn dạy': 'Toán',
          },
          {
            'Họ tên': 'Thầy Trần Văn D',
            Email: 'tranvand@email.com',
            'Số điện thoại': '0444555666',
            'Ngày sinh': '1985-08-25',
            'Giới tính': 'Nam',
            'Môn dạy': 'Tiếng Anh, Ngữ văn',
          },
        ];
        break;

      case UserRole.Parent:
        headers = ['Họ tên', 'Email', 'Số điện thoại', 'Email con (học sinh)'];
        sampleData = [
          {
            'Họ tên': 'Phụ huynh A',
            Email: 'phuhuynha@email.com',
            'Số điện thoại': '0777888999',
            'Email con (học sinh)': 'nguyenvana@email.com',
          },
          {
            'Họ tên': 'Phụ huynh B',
            Email: 'phuhuynhb@email.com',
            'Số điện thoại': '0999000111',
            'Email con (học sinh)': 'tranthib@email.com',
          },
        ];
        break;

      default:
        headers = ['Họ tên', 'Email', 'Số điện thoại', 'Ngày sinh'];
        sampleData = [
          {
            'Họ tên': 'Người dùng A',
            Email: 'usera@email.com',
            'Số điện thoại': '0123456789',
            'Ngày sinh': '2000-01-01',
          },
        ];
    }

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Template');

    // Add headers
    worksheet.columns = headers.map((header) => ({
      header,
      key: header,
      width: 25,
    }));

    // Add sample data rows
    sampleData.forEach((row) => {
      worksheet.addRow(row);
    });

    // Style header row
    const headerRow = worksheet.getRow(1);
    headerRow.font = { bold: true };

    const arrayBuffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(arrayBuffer);
  }
}
