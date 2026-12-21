import { PickType } from '@nestjs/swagger';
import { InviteUserDto } from './invite-user.dto';

export class UpdateUserRoleDto extends PickType(InviteUserDto, ['roleId']) {}
