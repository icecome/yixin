/**
 * IdentityController（F-02）：`GET /me`、`PATCH /me`。
 */
import { Body, Controller, Get, Patch } from '@nestjs/common';
import type { AuthUser, MeResponse, UserProfile } from '@chisu/shared-types';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { IdentityService } from './identity.service';
import { UpdateProfileDto } from './dto/update-profile.dto';

@Controller()
export class IdentityController {
  constructor(private readonly identity: IdentityService) {}

  /** 当前用户资料（含 profileCompleted，前端据此引导去配置页）。 */
  @Get('me')
  async me(@CurrentUser() user: AuthUser): Promise<MeResponse> {
    return this.identity.me(user);
  }

  /** 更新身份配置（昵称/插画头像/兴趣标签/时区/城市国家/写作自述）。 */
  @Patch('me')
  async update(@CurrentUser() user: AuthUser, @Body() dto: UpdateProfileDto): Promise<MeResponse> {
    const updated: UserProfile = await this.identity.updateProfile(user, dto);
    return { user: updated };
  }
}
