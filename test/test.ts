/*
 * Author    : Francesco
 * Created at: 2026-12-12 17:23
 * Edited by : Francesco
 * Edited at : 2026-12-12 17:27
 *
 * Copyright (c) 2026 Xevolab S.R.L.
 */

import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
	authorize, parsePermissions, stringifyPermissions, validatePermission,
} from "../src/index";

test("exact-resource permissions do not extend to descendants", () => {
	const granted = parsePermissions([["access@users:123$"]]);

	assert.equal(authorize(granted, "access@users:123"), true);
	assert.equal(authorize(granted, "access@users:123:sensitive:1"), false);
	assert.equal(authorize(granted, "access@users:456"), false);
});

test("exact-resource permissions override inheritable rules only at the same target", () => {
	const granted = parsePermissions([["access@users", "-access@users:123", "access@users:123$"]]);

	assert.equal(authorize(granted, "access@users:123"), true);
	assert.equal(authorize(granted, "access@users:123:sensitive"), false);
	assert.equal(authorize(granted, "access@users:456:sensitive"), true);

	const denied = parsePermissions([["access@users:123", "-access@users:123$"]]);
	assert.equal(authorize(denied, "access@users:123"), false);
	assert.equal(authorize(denied, "access@users:123:sensitive"), true);
});

test("exact-resource rules support app targets and wildcard permissions", () => {
	const granted = parsePermissions([["*@users$", "access@users::profile$", "-*@users:123:profile$"]]);

	assert.equal(authorize(granted, "edit@users"), true);
	assert.deepEqual(authorize(granted, "edit@users", false), {
		ok: true,
		authorized: true,
		message: "The permission +*@users$ grants access",
	});
	assert.equal(authorize(granted, "edit@users:123"), false);
	assert.equal(authorize(granted, "access@users:456:profile"), true);
	assert.equal(authorize(granted, "access@users:456:profile:1"), false);
	assert.equal(authorize(granted, "access@users:123:profile"), false);
});

test("exact-resource and inheritable rules merge independently and round-trip", () => {
	const granted = parsePermissions([
		["access@users$", "access@users:123", "-access@users:123$"],
		["-access@users$", "-access@users:123", "access@users:123$"],
	]);

	assert.equal(authorize(granted, "access@users"), false);
	assert.equal(authorize(granted, "access@users:123"), true);
	assert.equal(authorize(granted, "access@users:123:child"), false);
	assert.deepEqual(parsePermissions([stringifyPermissions(granted)]), granted);
});

test("the suffix is valid only at the end of granted permissions", () => {
	for (const permission of ["access@users$", "-*@users:123$", "access@users::profile$"]) {
		assert.equal(validatePermission(permission), true);
		assert.deepEqual(authorize(parsePermissions([[permission]]), permission, false), {
			ok: false,
			authorized: false,
			error: "Invalid requested permission",
		});
	}

	const invalid = ["access@users$$", "access@users$:123", "access@users:123$:child", "access@users:$", "access@users$\n"];
	for (const permission of invalid) assert.equal(validatePermission(permission), false);
});

test("resource-specific grants and denies enforce access at each depth", () => {
	const granted = parsePermissions([[
		"access@users",
		"-access@users:user1",
		"access@users:user1$",
		"access@users:user1:profile$",
		"access@users:user1:sensitive:public",
	]]);
	const cases: Array<[string, boolean]> = [
		["access@users", true],
		["access@users:user1", true],
		["access@users:user1:profile", true],
		["access@users:user1:profile:details", false],
		["access@users:user1:sensitive", false],
		["access@users:user1:sensitive:private", false],
		["access@users:user1:sensitive:public", true],
		["access@users:user1:sensitive:public:details", true],
		["access@users:user2:sensitive", true],
		["edit@users:user1", false],
		["access@projects:user1", false],
	];

	for (const [request, ok] of cases) assert.equal(authorize(granted, request), ok, request);
});

test("exact-only wildcard denies do not block independently inherited access to descendants", () => {
	const granted = parsePermissions([[
		"access@users",
		"-access@users::sensitive$",
		"access@users:user1:sensitive$",
		"*@users:user1$",
		"-edit@users:user1$",
	]]);
	const cases: Array<[string, boolean]> = [
		["access@users:user1", true],
		["edit@users:user1", false],
		["delete@users:user1", true],
		["delete@users:user1:profile", false],
		["access@users:user1:sensitive", true],
		["access@users:user2:sensitive", false],
		["access@users:user2:sensitive:details", true],
		["access@users:user2:profile", true],
	];

	for (const [request, ok] of cases) assert.equal(authorize(granted, request), ok, request);
});

test("block priority and same-block conflicts apply independently to each scope", () => {
	for (const conflictingRules of [
		["access@users:user1$", "-access@users:user1$"],
		["-access@users:user1$", "access@users:user1$"],
	]) {
		const granted = parsePermissions([
			["access@users", "-access@users:user1"],
			conflictingRules,
			["-access@users:user1:profile$"],
		]);

		assert.equal(authorize(granted, "access@users:user1"), true);
		assert.equal(authorize(granted, "access@users:user1:profile"), false);
		assert.equal(authorize(granted, "access@users:user1:profile:details"), false);
		assert.equal(authorize(granted, "access@users:user2:profile"), true);
	}

	const overridden = parsePermissions([
		["access@users:user1", "access@users:user1$"],
		["-access@users:user1$"],
	]);
	assert.equal(authorize(overridden, "access@users:user1"), false);
	assert.equal(authorize(overridden, "access@users:user1:profile"), true);
});
