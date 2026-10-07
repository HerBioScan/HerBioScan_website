<?php

// Only the rules used by the login, register and admin user forms are translated here;
// any other key falls back to Laravel's built-in English messages.
return [
    'confirmed' => ':attribute两次输入不一致。',
    'email' => ':attribute必须是有效的电子邮件地址。',
    'image' => ':attribute必须是图片。',
    'in' => '所选的:attribute无效。',
    'max' => [
        'file' => ':attribute不能大于 :max KB。',
        'string' => ':attribute不能超过 :max 个字符。',
    ],
    'min' => [
        'string' => ':attribute至少需要 :min 个字符。',
    ],
    'password' => [
        'letters' => ':attribute必须至少包含一个字母。',
        'mixed' => ':attribute必须至少包含一个大写字母和一个小写字母。',
        'numbers' => ':attribute必须至少包含一个数字。',
        'symbols' => ':attribute必须至少包含一个特殊字符。',
    ],
    'required' => ':attribute不能为空。',
    'string' => ':attribute必须是文本。',
    'unique' => '该:attribute已被使用。',

    'attributes' => [
        'name' => '全名',
        'email' => '电子邮件',
        'password' => '密码',
        'password_confirmation' => '确认密码',
        'role' => '角色',
        'status' => '状态',
        'photo' => '照片',
    ],
];
