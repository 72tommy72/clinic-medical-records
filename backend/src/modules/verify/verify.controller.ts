import { Controller, Get, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { PrescriptionVerificationResponse } from './dto/prescription-verification.response';
import { VerifyService } from './verify.service';

/** What the QR on a printed prescription resolves to. Open: a pharmacist has no account. */
@ApiTags('Verify')
@Controller('verify')
export class VerifyController {
  constructor(private readonly verify: VerifyService) {}

  @Public()
  @Get('prescriptions/:code')
  prescription(
    @Param('code') code: string,
  ): Promise<PrescriptionVerificationResponse> {
    return this.verify.prescription(code);
  }
}
